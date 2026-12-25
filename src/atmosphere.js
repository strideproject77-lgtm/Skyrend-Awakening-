// Regional atmosphere: day/night lighting, biome skies and local weather particles.
import * as THREE from 'three';

export const ATMOSPHERES = {
  coast:{day:'#8fd3ff',night:'#142447',fog:'#82b8d2',weather:'mist',particle:'#c9f4ff',fogFar:220},
  forest:{day:'#a9d9a5',night:'#152b31',fog:'#8cb99a',weather:'petals',particle:'#f5a9c5',fogFar:190},
  volcanic:{day:'#d49a78',night:'#241a2b',fog:'#9c5a49',weather:'ash',particle:'#ff9b55',fogFar:175},
  ice:{day:'#c4e8fa',night:'#172947',fog:'#a8ccdf',weather:'snow',particle:'#f1fbff',fogFar:205},
  mystic:{day:'#b8a4e5',night:'#171936',fog:'#a18dcf',weather:'starlight',particle:'#e2c3ff',fogFar:230},
  ruins:{day:'#8cc6c3',night:'#102a38',fog:'#5e9b9b',weather:'spores',particle:'#74e2d4',fogFar:180}
};

export function atmosphereFor(biome) {
  return ATMOSPHERES[biome] || ATMOSPHERES.coast;
}

export function createAtmosphere(scene, lights) {
  const count=150, positions=new Float32Array(count*3), geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const weatherMaterial=new THREE.PointsMaterial({color:'#ffffff',size:.09,transparent:true,opacity:.72,depthWrite:false,sizeAttenuation:true});
  const weather=new THREE.Points(geometry,weatherMaterial);weather.frustumCulled=false;scene.add(weather);

  const starPositions=new Float32Array(180*3);
  for(let i=0;i<180;i++){
    starPositions[i*3]=(Math.sin(i*91.7)*.5+.5)*170-85;
    starPositions[i*3+1]=22+(i%13)*3.8;
    starPositions[i*3+2]=(Math.cos(i*37.1)*.5+.5)*170-85;
  }
  const starGeometry=new THREE.BufferGeometry();
  starGeometry.setAttribute('position',new THREE.BufferAttribute(starPositions,3));
  const starMaterial=new THREE.PointsMaterial({color:'#e5eaff',size:.11,transparent:true,opacity:.75,depthWrite:false});
  const stars=new THREE.Points(starGeometry,starMaterial);stars.frustumCulled=false;scene.add(stars);

  const sunOrb=new THREE.Mesh(new THREE.SphereGeometry(2.4,16,12),new THREE.MeshBasicMaterial({color:'#fff0b5'}));
  const moonOrb=new THREE.Mesh(new THREE.SphereGeometry(1.55,16,12),new THREE.MeshBasicMaterial({color:'#d9e5ff'}));
  scene.add(sunOrb,moonOrb);

  const nightColor=new THREE.Color('#142447'),dayColor=new THREE.Color('#8fd3ff'),fogColor=new THREE.Color('#82b8d2');
  const scratch=new THREE.Color();
  let currentBiome='';
  function update(time,biome,x,z) {
    const profile=atmosphereFor(biome);
    if(currentBiome!==biome){
      currentBiome=biome||'coast';
      dayColor.set(profile.day);nightColor.set(profile.night);fogColor.set(profile.fog);
      weatherMaterial.color.set(profile.particle);
      weatherMaterial.size=profile.weather==='snow'?.12:profile.weather==='mist'?.16:.09;
      weatherMaterial.opacity=profile.weather==='mist'?.24:.7;
    }
    const cycle=time*.018-1.05;
    const daylight=THREE.MathUtils.clamp(.52+Math.sin(cycle)*.48,.08,1);
    scratch.copy(nightColor).lerp(dayColor,daylight);
    scene.background.copy(scratch);
    scene.fog.color.copy(scratch).lerp(fogColor,.28);
    scene.fog.far=profile.fogFar;
    lights.sun.intensity=.28+daylight*1.95;
    lights.fill.intensity=.12+(1-daylight)*.46;
    lights.hemisphere.intensity=.55+daylight*1.45;
    lights.sun.position.set(x+Math.cos(cycle)*70,18+daylight*62,z+Math.sin(cycle)*45);
    lights.fill.position.set(x-35,22,z-28);
    sunOrb.position.set(x+Math.cos(cycle)*58,20+daylight*58,z+Math.sin(cycle)*45);
    sunOrb.visible=daylight>.18;
    moonOrb.position.set(x-Math.cos(cycle)*55,20+(1-daylight)*55,z-Math.sin(cycle)*42);
    moonOrb.visible=daylight<.62;
    stars.position.set(x,0,z);stars.visible=daylight<.34;starMaterial.opacity=(.34-daylight)*2.5;

    for(let i=0;i<count;i++){
      const seed=i*17.173;
      const drift=time*(profile.weather==='snow'?.22:profile.weather==='ash'?.12:.16);
      const px=Math.sin(seed+drift)*18+Math.cos(seed*.31+time*.08)*4;
      const pz=Math.cos(seed*.73+drift*.7)*18;
      const fall=(i*1.91+time*(profile.weather==='snow'?2.8:profile.weather==='ash'?.8:1.7))%24;
      positions[i*3]=x+px;positions[i*3+1]=profile.weather==='mist'?1.2+Math.sin(seed+time)*.7:fall-3;positions[i*3+2]=z+pz;
    }
    geometry.attributes.position.needsUpdate=true;
    weather.visible=!!biome;
  }
  return {update,dispose(){scene.remove(weather,stars,sunOrb,moonOrb);geometry.dispose();starGeometry.dispose();weatherMaterial.dispose();starMaterial.dispose();}};
}
