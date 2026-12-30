const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
`;

// Sky radiance is shared by the dome, fog, ambient light and reflections.
const SKY = `
uniform vec3 uSunDir, uSunColor, uZenith, uHorizon;
uniform float uCloud, uTime, uNight;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
vec3 skyBase(vec3 d){
  float h = clamp(d.y, 0., 1.);
  vec3 c = mix(uHorizon, uZenith, pow(h, .55));
  float s = max(dot(d, uSunDir), 0.);
  c += uSunColor * (pow(s, 8.)*.12 + pow(s, 64.)*.25) * (1.-uCloud*.7);
  if (d.y < 0.) c = mix(c, uHorizon*.45, clamp(-d.y*4., 0., 1.));
  return c;
}`;

export const SKY_VS = HEAD + `
uniform mat4 uInvViewProj; uniform vec3 uCamera; out vec3 vDir;
void main(){
  vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1.;
  vec4 w = uInvViewProj*vec4(p,1.,1.);
  vDir = w.xyz/w.w - uCamera;
  gl_Position = vec4(p,.99999,1.);
}`;

export const SKY_FS = HEAD + SKY + `
in vec3 vDir; out vec4 o;
void main(){
  vec3 d = normalize(vDir), c = skyBase(d);
  c += uSunColor * smoothstep(.9993,.9997,dot(d,uSunDir)) * 14. * (1.-uCloud);
  if (d.y > .02) {
    vec2 uv = d.xz/(d.y+.12)*1.6 + uTime*.006;
    float n = vnoise(uv)*.5 + vnoise(uv*2.3)*.28 + vnoise(uv*5.1)*.15 + vnoise(uv*11.)*.07;
    float cover = smoothstep(.72-uCloud*.5, .9-uCloud*.35, n) * smoothstep(.02,.2,d.y);
    vec3 cloudCol = mix(uHorizon*1.15, uSunColor*.55+uZenith*.4, clamp((n-.5)*1.8,0.,1.)) * (1.-uCloud*.45);
    c = mix(c, cloudCol, cover*.9);
    vec2 sp = d.xz/(d.y+.4)*220.;
    c += step(.9975, h21(floor(sp))) * uNight * (1.-cover) * (1.-uCloud) * 1.2;
  }
  o = vec4(c,1.);
}`;

export const SCENE_VS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal; layout(location=2) in vec3 aColor;
layout(location=3) in vec4 aMat; layout(location=4) in vec2 aUv;
layout(location=5) in vec4 iPos; layout(location=6) in vec4 iScale;
uniform mat4 uViewProj, uModel; uniform float uTime, uWind;
out vec3 vWorld, vNormal, vColor, vLocal; out vec4 vMat; out vec2 vUv;
void main(){
  float c = cos(iPos.w), s = sin(iPos.w);
  mat3 R = mat3(c,0,-s, 0,1,0, s,0,c);
  vec3 p = R*(aPos*iScale.xyz) + iPos.xyz;
  vec4 w = uModel*vec4(p,1.);
  if (aMat.w > 4.5 && aMat.w < 5.5) {
    float k = max(aPos.y,0.)*.012*uWind;
    w.x += sin(uTime*1.7 + w.x*.13 + w.z*.11)*k;
    w.z += cos(uTime*1.3 + w.z*.17)*k;
  }
  vWorld = w.xyz; vLocal = aPos;
  vNormal = mat3(uModel)*(R*(aNormal/iScale.xyz));
  vColor = aColor * (1. + iScale.w); vMat = aMat; vUv = aUv;
  gl_Position = uViewProj*w;
}`;

export const SCENE_FS = HEAD + SKY + `
in vec3 vWorld, vNormal, vColor, vLocal; in vec4 vMat; in vec2 vUv; out vec4 o;
uniform vec3 uCamera, uPaint, uAmbientSky, uAmbientGround;
uniform float uFog, uWet, uBrake, uHeadOn, uFlake, uAlpha;
uniform vec4 uPaintParams;
uniform mat4 uShadowMat; uniform sampler2DShadow uShadow; uniform float uShadowOn, uShadowTexel;
uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir; uniform float uHeadPower;

float shadow(vec3 n){
  if (uShadowOn < .5) return 1.;
  vec4 p = uShadowMat*vec4(vWorld + n*.12, 1.);
  vec3 q = p.xyz/p.w*.5+.5;
  if (q.x<0.||q.x>1.||q.y<0.||q.y>1.||q.z>1.) return 1.;
  float s = 0.;
  for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) s += texture(uShadow, vec3(q.xy+vec2(x,y)*uShadowTexel, q.z-.0006));
  float edge = smoothstep(.4,.5,max(abs(q.x-.5),abs(q.y-.5)));
  return mix(s/9., 1., edge);
}

void main(){
  int kind = int(vMat.w+.5);
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing && kind != 5) N = -N;
  vec3 V = normalize(uCamera - vWorld);
  float dist = length(uCamera - vWorld);
  vec3 albedo = vColor; float rough = vMat.x, metal = vMat.y, emit = vMat.z, coat = 0., alpha = 1.;
  float near = 1. - smoothstep(40., 140., dist);

  if (kind == 1) {
    albedo = uPaint; metal = uPaintParams.x; rough = uPaintParams.y; coat = uPaintParams.z;
    albedo *= 1. + (h21(floor(vLocal.xz*260.+vLocal.y*97.))-.5)*uFlake*near;
  } else if (kind == 2) {
    alpha = uAlpha; rough = .04; metal = 0.; coat = 1.;
  } else if (kind == 3) {
    float grain = vnoise(vWorld.xz*9.)*.5 + vnoise(vWorld.xz*31.)*.5;
    albedo *= 1. + (grain-.5)*.55*near + (vnoise(vWorld.xz*.35)-.5)*.25;
    float hw = vMat.z; emit = 0.;
    float x = vUv.x, ax = abs(x);
    float aa = fwidth(x)+.01;
    float edge = 1.-smoothstep(.09, .09+aa, abs(ax-(hw-.45)));
    float centre = 1.-smoothstep(.08, .08+aa, abs(ax-.17));
    float lane = hw > 6.5 ? (1.-smoothstep(.08,.08+aa,abs(ax-hw*.5))) * step(fract(vUv.y/12.),.4) : 0.;
    float wear = .75 + .25*vnoise(vWorld.xz*2.);
    albedo = mix(albedo, vec3(.72,.72,.68)*wear, max(edge,lane));
    albedo = mix(albedo, vec3(.75,.48,.06)*wear, centre);
    float track = exp(-pow((abs(ax-hw*.5)-.85)*2.2, 2.));
    albedo *= 1. - track*.14;
    float puddle = smoothstep(.45,.75,vnoise(vWorld.xz*.22));
    rough = mix(rough, mix(.22,.04,puddle), uWet); albedo *= 1.-uWet*.45; coat = uWet*(.5+puddle*.5);
  } else if (kind == 4 || kind == 10) {
    float a = vnoise(vWorld.xz*.11), b = vnoise(vWorld.xz*1.3), c = vnoise(vWorld.xz*7.);
    albedo *= .78 + a*.3 + (b-.5)*.3 + (c-.5)*.45*near;
    float slope = 1.-N.y;
    vec3 rock = vec3(.16,.145,.13)*(.6+vnoise(vec2(vWorld.x+vWorld.z, vWorld.y*5.)*.35)*.8);
    if (kind == 4) albedo = mix(albedo, rock, smoothstep(.2,.42,slope));
    rough = mix(rough, .4, uWet*.7); albedo *= 1.-uWet*.3;
  } else if (kind == 5) {
    albedo *= .7 + .6*vnoise(vWorld.xz*3.+vWorld.y*2.3);
  } else if (kind == 6) {
    vec3 an = abs(N);
    float u = an.x > an.z ? vWorld.z : vWorld.x;
    vec2 cell = vec2(u/2.6, vWorld.y/3.3);
    vec2 f = fract(cell);
    float win = step(.16,f.x)*step(f.x,.86)*step(.22,f.y)*step(f.y,.82)*step(an.y,.5);
    float id = h21(floor(cell)+floor(vWorld.x*.01)*7.);
    albedo = mix(albedo, vec3(.03,.05,.07), win);
    rough = mix(rough, .08, win); metal = mix(0., .55, win);
    emit = win * step(.55,id) * uNight * (1.5+id);
  } else if (kind == 7) {
    emit = .25 + uBrake*3.5;
  } else if (kind == 8) {
    emit = .35 + uHeadOn*5.;
  } else if (kind == 9) {
    vec2 w = floor((vLocal.xz + vLocal.yy)*55.);
    albedo *= .6 + mod(w.x+w.y,2.)*.9*near;
  }

  float nl = max(dot(N,uSunDir),0.);
  float nv = max(dot(N,V),1e-3);
  float sh = nl > 0. ? shadow(N) : 0.;
  vec3 H = normalize(uSunDir+V);
  float nh = max(dot(N,H),0.), vh = max(dot(V,H),0.);
  float a2 = pow(max(rough,.045),4.);
  float D = a2/(3.14159*pow(nh*nh*(a2-1.)+1.,2.));
  vec3 F0 = mix(vec3(.04), albedo, metal);
  vec3 F = F0 + (1.-F0)*pow(1.-vh,5.);
  float k = pow(rough+1.,2.)/8.;
  float G = nl/(nl*(1.-k)+k) * nv/(nv*(1.-k)+k);
  vec3 spec = min(D*F*G/(4.*nl*nv+1e-4), vec3(30.));
  vec3 diffuse = albedo*(1.-metal);
  vec3 col = (diffuse + spec)*uSunColor*nl*sh;
  vec3 amb = mix(uAmbientGround, uAmbientSky, N.y*.5+.5);
  col += diffuse*amb;
  vec3 R = reflect(-V,N);
  vec3 env = mix(skyBase(R), amb, rough);
  if (R.y < 0.) env = mix(env, uAmbientGround*.8, clamp(-R.y*3.,0.,1.));
  vec3 Fa = F0 + (max(vec3(1.-rough),F0)-F0)*pow(1.-nv,5.);
  col += env*Fa*(1.-rough*.7);
  if (coat > 0.) {
    float cf = (.04+.96*pow(1.-nv,5.))*coat;
    col = col*(1.-cf) + skyBase(R)*cf;
    col += uSunColor*pow(max(dot(R,uSunDir),0.),600.)*sh*coat*2.5;
  }
  if (uHeadPower > 0.) for (int i=0;i<2;i++) {
    vec3 L = uHeadPos[i]-vWorld; float d = length(L); L /= d;
    float cone = smoothstep(.82,.97,dot(-L,uHeadDir));
    col += diffuse*vec3(1.,.95,.82)*cone*max(dot(N,L),0.)*uHeadPower/(1.+d*d*.008);
  }
  col += albedo*emit;
  if (kind == 2) alpha = clamp(alpha + pow(1.-nv,3.)*.6, 0., 1.);
  float fog = 1. - exp(-pow(dist*uFog, 1.35));
  vec3 fd = -V; fd.y = max(fd.y, 0.02);
  col = mix(col, skyBase(normalize(fd)), clamp(fog,0.,1.));
  o = vec4(col, alpha);
}`;

export const SHADOW_FS = HEAD + `void main(){}`;

export const WATER_VS = HEAD + `
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj; uniform float uTime; out vec3 vWorld; out float vDepth;
void main(){
  vec3 p = vec3(aPos.x, 0., aPos.z);
  vDepth = aPos.y;
  float k = clamp(vDepth/4., 0., 1.);
  p.y += (sin(p.x*.07+uTime*1.1)*.14 + sin(p.z*.11-uTime*.9)*.1)*k;
  vWorld = p;
  gl_Position = uViewProj*vec4(p,1.);
}`;

export const WATER_FS = HEAD + SKY + `
in vec3 vWorld; in float vDepth; out vec4 o;
uniform vec3 uCamera; uniform float uFog;
void main(){
  if (vDepth < -.6) discard;
  vec2 p = vWorld.xz; float t = uTime;
  vec3 V = normalize(uCamera-vWorld);
  float dist = length(uCamera-vWorld);
  float e = .35;
  #define W(q) (vnoise((q)*.12+vec2(t*.21,t*.13))*.8 + vnoise((q)*.37-vec2(t*.3,-t*.17))*.3 + vnoise((q)*1.1+t*.4)*.1)
  float h = W(p);
  vec3 N = normalize(vec3((h-W(p+vec2(e,0.)))*1.6, 1., (h-W(p+vec2(0.,e)))*1.6));
  N = normalize(mix(N, vec3(0,1,0), smoothstep(100.,900.,dist)*.85));
  vec3 R = reflect(-V,N); R.y = abs(R.y);
  float F = .02 + .98*pow(1.-max(dot(N,V),0.),5.);
  vec3 deep = vec3(.004,.03,.055), shallow = vec3(.03,.2,.19);
  vec3 body = mix(shallow, deep, smoothstep(0.,9.,vDepth)) * (uAmbientish());
  vec3 col = mix(body, skyBase(R), F);
  col += uSunColor*pow(max(dot(R,uSunDir),0.),350.)*4.*(1.-uCloud);
  float foam = (1.-smoothstep(0.,1.3,vDepth + sin(t*1.4+p.x*.2+p.y*.17)*.35)) * smoothstep(.35,.7,vnoise(p*1.4+t*.5));
  col = mix(col, vec3(.7)*(1.-uNight*.85), foam);
  float fog = 1.-exp(-pow(dist*uFog,1.35));
  vec3 fd = -V; fd.y = .02;
  col = mix(col, skyBase(normalize(fd)), fog);
  o = vec4(col, clamp(.55+vDepth*.18+F, 0., 1.));
}`.replace('void main(){', 'float uAmbientish(){ return 1.2 - uNight; }\nvoid main(){');

export const LINE_VS = HEAD + `
layout(location=0) in vec4 aPos; uniform mat4 uViewProj; out float vA;
void main(){ vA = aPos.w; gl_Position = uViewProj*vec4(aPos.xyz,1.); gl_PointSize = 40./max(gl_Position.w,1.); }`;
export const LINE_FS = HEAD + `
in float vA; uniform vec4 uColor; out vec4 o; void main(){ o = vec4(uColor.rgb, uColor.a*vA); }`;

export const FULL_VS = HEAD + `
out vec2 vUv;
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.-1.,0.,1.); }`;

export const BLOOM_FS = HEAD + `
in vec2 vUv; uniform sampler2D uTex; uniform vec2 uStep; uniform float uThreshold; out vec4 o;
void main(){
  vec3 s = vec3(0.); float w[5] = float[](.227,.195,.122,.054,.016);
  for (int i=-4;i<=4;i++) s += max(texture(uTex, vUv+uStep*float(i)).rgb - uThreshold, 0.)*w[abs(i)];
  o = vec4(s,1.);
}`;

export const COMPOSITE_FS = HEAD + `
in vec2 vUv; uniform sampler2D uTex, uBloom; uniform vec2 uTexel; uniform float uExposure, uBlur, uBloomOn; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 uv = vUv;
  vec3 c = texture(uTex,uv).rgb;
  // Edge-aware neighbourhood blend for anti-aliasing.
  vec3 n = texture(uTex,uv+vec2(0,uTexel.y)).rgb, s = texture(uTex,uv-vec2(0,uTexel.y)).rgb;
  vec3 e = texture(uTex,uv+vec2(uTexel.x,0)).rgb, w = texture(uTex,uv-vec2(uTexel.x,0)).rgb;
  vec3 lum = vec3(.299,.587,.114);
  float l = dot(c,lum), contrast = max(max(abs(dot(n,lum)-l),abs(dot(s,lum)-l)), max(abs(dot(e,lum)-l),abs(dot(w,lum)-l)));
  if (contrast > .08) c = mix(c, (n+s+e+w)*.25, .45);
  vec2 rad = uv-.5; float r2 = dot(rad,rad);
  if (uBlur > .001) {
    vec3 acc = c;
    for (int i=1;i<6;i++) acc += texture(uTex, uv - rad*float(i)*uBlur*r2*.06).rgb;
    c = acc/6.;
  }
  if (uBloomOn > .5) c += texture(uBloom,uv).rgb*.55;
  c = aces(c*uExposure);
  c = pow(c, vec3(1./2.2));
  c *= 1. - r2*.38;
  o = vec4(c,1.);
}`;
