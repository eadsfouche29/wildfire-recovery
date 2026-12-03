(function(){
  'use strict';
  var stage=document.getElementById('stage');
  var H=40;               // world height of ratio = 1
  var EXAG=1.5;           // terrain vertical exaggeration (1 = true scale, using the north-south metres per world unit)
  var cur={fire:'dixie',pal:'heat',w:.75,year:2022,sev:{1:true,2:true,3:true},nf:true,below:false,img:true,per:true};
  
  //choose fire
  var FIRES={
    dixie: {name:'Dixie Fire',          file:'data/cells_dixie.json',  ignition:'July 14, 2021'},
    north: {name:'North Complex Fire',  file:'data/cells_north.json',  ignition:'August 17, 2020'},
    august:{name:'August Complex Fire', file:'data/cells_august.json', ignition:'August 17, 2020'},
    creek: {name:'Creek Fire',          file:'data/cells_creek.json',  ignition:'September 5, 2020'},
    caldor:{name:'Caldor Fire',         file:'data/cells_caldor.json', ignition:'August 15, 2021'},
    castle:{name:'Castle Fire',         file:'data/cells_castle.json', ignition:'August 19, 2020'}
  };
  var cache={};

var QS=new URLSearchParams(location.search);
var STUDY=QS.has('study');                                   // ?study
if(QS.get('fire')&&FIRES[QS.get('fire')])cur.fire=QS.get('fire');   // ?fire=north
if(STUDY)document.body.classList.add('study');
var STUDY_CELLS={                                           // [ix,iy] of the cells marked A, B and C in 2025
  dixie:{2025:{A:[60,54],B:[17,55],C:[5,48]}},
  north:{2025:{A:[35,22],B:[42,35],C:[56,32]}}
};
var markers=[];
  
  // severity encoding: mesh + wireframe (the only one kept)
  var ENC={
    1:{op:1,wire:false,n:1},                                                      // high: solid
    2:{op:1,wire:true,n:1,clean:true,rings:8,cols:2,top:3,fill:.65},              // moderate: wireframe
    3:{op:1,wire:true,n:1,clean:true,rings:0,fill:.4}                             // low: faint wireframe
  };
  var LEG=['High (solid mesh)','Moderate (wireframe)','Low (faint wireframe)'];
  
  var D=null,Y=null,scene,camera,renderer,controls,meshes=[],cellsByMesh=[],extras=[],gridGroup,nfLine,raycaster=new THREE.Raycaster(),mouse=new THREE.Vector2();
  
  //two color options to play around with 
  var PALETTES={
    green:  [[0,'#DBE9B4'],[.35,'#8FC16A'],[.65,'#3F9A45'],[1,'#0B5A32']],
    heat: [[0,'#D9480F'],[.33,'#F5D431'],[.66,'#8FD16A'],[1,'#0B5A32']],   // orange, yellow, light green, dark green  // orange -> yellow -> two kinds of green
  };
  Object.keys(PALETTES).forEach(function(k){
    PALETTES[k]=PALETTES[k].map(function(s){return [s[0],new THREE.Color(s[1])]});
  });
  var STOPS_CSS={
    green:'#DBE9B4,#8FC16A 35%,#3F9A45 65%,#0B5A32',
    heat: '#D9480F,#F5D431 33%,#8FD16A 66%,#0B5A32'
  };
  function ramp(t){
    var R=PALETTES[cur.pal];
    t=Math.max(0,Math.min(1,t));
    for(var i=1;i<R.length;i++){
      if(t<=R[i][0]){var a=R[i-1],b=R[i],u=(t-a[0])/(b[0]-a[0]);return a[1].clone().lerp(b[1],u);}
    }
    return R[R.length-1][1].clone();
  }
  
  // bar height = structural loss = 1 - structural ratio (a fully recovered cell, or one that gained structure, is a thin flat tile)
  function hOf(c){return Math.max(1,Math.min(1,Math.max(0,1-c.sr))*H)}   // minimum 1 unit: a cell with no loss is a thin flat tile, so it never looks like missing data
  function thrLoss(){return 1-D.meta.noise_floor_plane_z}      // loss at the threshold (0.38 for Dixie)
  function T(){
    var v=D?thrLoss().toFixed(2):'';
    return {
      key:'could-be-noise zone (loss below '+v+')',
      stat:'rise above the noise zone (loss above '+v+')',
      share:'Share of cells above the noise zone',
      line:'Noise zone: loss below <b>'+v+'</b>'
    };
  }
  function applyText(){var e=$('nf-t');if(e)e.textContent=T().key}

  function edgeLines(cs,m,rp,op,rings,cols,top){
    var E=[[0,0,0,1,0,0],[1,0,0,1,0,1],[1,0,1,0,0,1],[0,0,1,0,0,0],
           [0,1,0,1,1,0],[1,1,0,1,1,1],[1,1,1,0,1,1],[0,1,1,0,1,0],
           [0,0,0,0,1,0],[1,0,0,1,1,0],[1,0,1,1,1,1],[0,0,1,0,1,1]];
    for(var j=1;j<=rings;j++){var f=j/(rings+1);
      E.push([0,f,0,1,f,0],[1,f,0,1,f,1],[1,f,1,0,f,1],[0,f,1,0,f,0]);}
    for(var j=1;j<=(cols||0);j++){var f=j/(cols+1);   // extra vertical lines on each of the 4 faces
            E.push([f,0,0,f,1,0],[f,0,1,f,1,1],[0,0,f,0,1,f],[1,0,f,1,1,f]);}
    for(var j=1;j<=(top||0);j++){var f=j/(top+1);    // stripes across the top face
      E.push([0,1,f,1,1,f]);}
    var pos=[],col=[];
    cs.forEach(function(c){
      var hh=hOf(c),x0=c.ix+.5-cur.w/2,z0=(m.grid.ny-1-c.iy)+.5-cur.w/2,y0=cellGround(c);
      var k=ramp((c.nr-rp[0])/(rp[1]-rp[0]));
      E.forEach(function(e){for(var i=0;i<2;i++){
        pos.push(x0+e[i*3]*cur.w,y0+e[i*3+1]*hh,z0+e[i*3+2]*cur.w);col.push(k.r,k.g,k.b);}});
    });
    var g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    var L=new THREE.LineSegments(g,new THREE.LineBasicMaterial({vertexColors:true,transparent:op<1,opacity:op}));
    L.renderOrder=1;return L;
  }
  
  function $(id){return document.getElementById(id)}
  function dark(){if(window.THEME==='bone')return false;var r=document.documentElement.getAttribute('data-theme');return r?r==='dark':window.matchMedia('(prefers-color-scheme:dark)').matches}
  
  
  //load the actual data
  function loadData(key){
    if(cache[key])return Promise.resolve(cache[key]);
    return Promise.all([
      fetch(FIRES[key].file).then(function(r){return r.json()}),
      fetch('data/base_'+key+'.json').then(function(r){return r.json()})
    ]).then(function(a){
      var d=a[0];d.base=a[1];
      if(STUDY)d.meta.slider=d.meta.slider.filter(function(y){return y.year===2022||y.year===2025});   // study: only 2022 and 2025, like the 2D baseline
      return fetch(d.base.dem.file).then(function(r){return r.arrayBuffer()}).then(function(buf){
        d.base.dem.h=new Uint16Array(buf);cache[key]=d;return d});
    });
  }

  // ---- terrain (DEM), Landsat imagery and MTBS perimeter ----------------------------------------------
  // data/base_<fire>.json: scene = [x0,z0,x1,z1] world rectangle covered by the terrain and imagery,
  // dem = heightmap (per_cell samples per cell edge), landsat = one summer image per slider year,
  // perimeter = MTBS burn boundary rings as flat [x,z,...] lists in world units.
  var terrain=null,terrainMat=null,perimeter=null,lineMats=[],texCache={},TERRAIN_PLAIN=0xA9AFB8;
  function groundAt(x,z){   // terrain height (world units) at world x,z, bilinear
    var B=D.base,s=B.scene,dm=B.dem,k=dm.per_cell;
    var fx=Math.max(0,Math.min(dm.cols-1.001,(x-s[0])*k)),fz=Math.max(0,Math.min(dm.rows-1.001,(z-s[1])*k));
    var i=Math.floor(fx),j=Math.floor(fz),u=fx-i,v=fz-j,h=dm.h,c=dm.cols;
    var e=h[j*c+i]*(1-u)*(1-v)+h[j*c+i+1]*u*(1-v)+h[(j+1)*c+i]*(1-u)*v+h[(j+1)*c+i+1]*u*v;
    return (e-dm.min_m)/dm.m_per_unit_ns*EXAG;
  }
  // Columns all start from one level plane at the lowest point of the scene (y = 0), under the terrain; the ground (and
  // the terrain's side walls) hide each column until it rises above the surface. A shared base keeps column tops and the
  // flat reference lines directly comparable.
  function baseAt(x,z){return 0}
  function floorAt(x,z){return groundAt(x,z)}   // where the grid and axis labels sit (visible, never buried)
  function cellGround(c){return baseAt(c.ix+.5,(D.meta.grid.ny-1-c.iy)+.5)}   // base of a cell's column
  function drape(pts,lift,step,fn){   // [x,z,x,z,...] -> [x,y,z,...] following the terrain, densified to `step`
    var out=[];step=step||.25;fn=fn||groundAt;
    for(var i=0;i+3<pts.length;i+=2){
      var ax=pts[i],az=pts[i+1],bx=pts[i+2],bz=pts[i+3],n=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/step));
      for(var t=0;t<n;t++){var x=ax+(bx-ax)*t/n,z=az+(bz-az)*t/n;out.push(x,fn(x,z)+lift,z)}
    }
    var lx=pts[pts.length-2],lz=pts[pts.length-1];out.push(lx,fn(lx,lz)+lift,lz);
    return out;
  }
  function buildTerrain(){
    if(terrain){scene.remove(terrain);terrain.geometry.dispose()}
    var B=D.base,s=B.scene,dm=B.dem,c=dm.cols,r=dm.rows,k=dm.per_cell;
    var pos=new Float32Array(c*r*3),uv=new Float32Array(c*r*2),idx=new Uint32Array((c-1)*(r-1)*6),p=0,q=0;
    for(var j=0;j<r;j++)for(var i=0;i<c;i++){
      pos[p++]=s[0]+i/k;pos[p++]=(dm.h[j*c+i]-dm.min_m)/dm.m_per_unit_ns*EXAG;pos[p++]=s[1]+j/k;
      uv[q++]=i/(c-1);uv[q++]=1-j/(r-1);
    }
    p=0;for(j=0;j<r-1;j++)for(i=0;i<c-1;i++){var a=j*c+i;idx[p++]=a;idx[p++]=a+c;idx[p++]=a+1;idx[p++]=a+1;idx[p++]=a+c;idx[p++]=a+c+1}
    var g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    g.setIndex(new THREE.BufferAttribute(idx,1));g.computeVertexNormals();
    if(!terrainMat)terrainMat=new THREE.MeshLambertMaterial({color:0xcccccc,polygonOffset:true,polygonOffsetFactor:3,polygonOffsetUnits:4});
    terrain=new THREE.Mesh(g,terrainMat);terrain.castShadow=terrain.receiveShadow=true;scene.add(terrain);
    buildSkirt(pos,c,r);
    setImagery();
  }
  // Solid side walls from the terrain edge down to just below the y = 0 plane, so the terrain reads as a block and,
  // seen from a low angle, still hides the buried part of columns that start from the plane below the terrain.
  var skirt=null,SKIRT_BOTTOM=-.5;
  function buildSkirt(pos,c,r){
    if(skirt){scene.remove(skirt);skirt.geometry.dispose();skirt.material.dispose()}
    var edges=[[],[],[],[]],i,j,v=[];
    for(i=0;i<c;i++){edges[0].push(i);edges[2].push((r-1)*c+i)}          // north and south edges
    for(j=0;j<r;j++){edges[1].push(j*c+c-1);edges[3].push(j*c)}            // east and west edges
    edges.forEach(function(e){
      for(var n=0;n+1<e.length;n++){
        var a=e[n]*3,b=e[n+1]*3,ax=pos[a],ay=pos[a+1],az=pos[a+2],bx=pos[b],by=pos[b+1],bz=pos[b+2];
        v.push(ax,ay,az, bx,by,bz, ax,SKIRT_BOTTOM,az,  bx,by,bz, bx,SKIRT_BOTTOM,bz, ax,SKIRT_BOTTOM,az);
      }
    });
    var g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));g.computeVertexNormals();
    skirt=new THREE.Mesh(g,new THREE.MeshLambertMaterial({color:0x6b6157,side:THREE.DoubleSide}));
    scene.add(skirt);
  }
  function landsatTex(key,year,cb){
    var L=(cache[key].base.landsat||{})[year],id=key+year;if(!L){cb(null);return}
    if(texCache[id]){cb(texCache[id]);return}
    new THREE.TextureLoader().load(L.file,function(t){
      t.encoding=THREE.LinearEncoding;t.anisotropy=renderer.capabilities.getMaxAnisotropy();
      texCache[id]=t;cb(t);
    });
  }
  function setImagery(){   // drape this year's Landsat image (or plain grey) on the terrain
    var key=cur.fire,year=cur.year;
    var L=(D.base.landsat||{})[year];
    if(!cur.img||!L){terrainMat.map=null;terrainMat.color.set(TERRAIN_PLAIN);terrainMat.needsUpdate=true;return}
    landsatTex(key,year,function(t){
      if(key!==cur.fire||year!==cur.year||!cur.img)return;   // the user moved on while it loaded
      terrainMat.map=t;terrainMat.color.setScalar(.8);terrainMat.needsUpdate=true;
    });
  }
  function buildPerimeter(){   // MTBS burn boundary: screen-constant fat line, white halo under ink
    if(perimeter){scene.remove(perimeter);perimeter.children.forEach(function(o){o.geometry.dispose()})}
    if(!lineMats.length){
      // both transparent so they draw in the same pass, halo first (renderOrder), ink on top
      lineMats=[new THREE.LineMaterial({color:0xffffff,linewidth:4.5,transparent:true,opacity:.95,depthWrite:false}),
                new THREE.LineMaterial({color:0x1F2A37,linewidth:2,transparent:true,depthWrite:false})];
    }
    perimeter=new THREE.Group();
    D.base.perimeter.forEach(function(ring){
      var pts=drape(ring,.6);
      lineMats.forEach(function(m,n){
        var g=new THREE.LineGeometry();g.setPositions(pts);
        var l=new THREE.Line2(g,m);l.computeLineDistances();l.renderOrder=2+n;perimeter.add(l);
      });
    });
    perimeter.visible=cur.per;scene.add(perimeter);
    setLineRes();
  }
  function setLineRes(){lineMats.forEach(function(m){m.resolution.set(stage.clientWidth,stage.clientHeight)})}

  loadData(cur.fire).then(function(d){D=d;init();}).catch(function(e){
    stage.insertAdjacentHTML('beforeend','<div id="nodata" style="display:flex">Could not load the data file ('+e.message+'). Serve this folder over http, not file://.</div>')});
  
  //add ignition date
  function setIgnition(){$('ign').innerHTML='<b>Ignition:</b> '+FIRES[cur.fire].ignition}
  
  function init(){
    var m=D.meta,g=m.grid;
    scene=new THREE.Scene();
    var w=stage.clientWidth,h=stage.clientHeight;
    var span=Math.max(g.nx,g.ny);
    camera=new THREE.OrthographicCamera(-w/h*span*.6,w/h*span*.6,span*.6,-span*.6,-1000,1000);
    //camera.position.set(g.nx*1.0,g.nx*0.9,-g.ny*0.6+g.ny); 
    camera.position.set(g.nx*.5+90,110,g.ny*.5+110);
    renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;   // PCF honours shadow.radius (soft edges)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.setSize(w,h);stage.appendChild(renderer.domElement);
    var cx=g.nx/2,cz=g.ny/2;
    controls=new THREE.OrbitControls(camera,renderer.domElement);
    controls.target.set(cx,H*.4,cz);controls.enableDamping=true;controls.dampingFactor=.08;controls.screenSpacePanning=true;
    controls.minZoom=.5;controls.maxZoom=14;camera.zoom=1.4;camera.updateProjectionMatrix();controls.maxPolarAngle=Math.PI/2.02;
    camera.lookAt(controls.target);controls.update();homeView();
    // two lights from different sides so every pair of column faces you can see at once gets a different shade
    // (top brightest; the south face (key light) > north (fill) > east > west). Relative shading only, the colors stay the same hue.
    buildLights();
    buildTerrain();buildPerimeter();buildBase();buildLines();buildSlider();buildPanel();
    var box='position:absolute;z-index:3;pointer-events:none;font-size:12px;line-height:1.35;padding:5px 8px;border-radius:6px;background:rgba(128,128,128,.14);';
    stage.insertAdjacentHTML('beforeend',
      '<div id="key" style="'+box+'right:8px;bottom:8px">'+
        '<div id="nf-l"><span style="display:inline-block;width:11px;height:11px;margin-right:6px;vertical-align:-1px;background:rgba(224,49,49,.35);border:1px solid #E03131"></span><span id="nf-t"></span></div>'+
        '<div id="flat-l"><span style="display:inline-block;width:11px;height:3px;margin-right:6px;vertical-align:3px;background:#8FD16A;border:1px solid #0B5A32"></span>flat tile = no structural loss</div>'+
      '</div>'+
      '<div id="tip"></div><div id="nodata"></div>');
    applyText();
    if(STUDY){                                  // study mode: nothing the 2D baseline cannot show
      var hide=function(id){var e=$(id);if(e)e.style.display='none'};
      var st=$('stats');if(st){var sc=st.closest('section');(sc||st).style.display='none'}   // the stats would answer the questions
      hide('rt-desc');hide('yrNote');                                         // explanations are given in the survey, to both views alike
      var fs=$('fire');if(fs){fs.disabled=true;fs.style.appearance='none';fs.style.border='0';fs.style.background='none';fs.style.color='inherit';fs.style.font='inherit'}
    }
    setIgnition();
    setYear(cur.year);
    window.addEventListener('resize',onResize);
    stage.addEventListener('pointermove',onMove);stage.addEventListener('pointerleave',function(){$('tip').style.display='none'});
    document.getElementById('reset').addEventListener('click',homeView);
    var mq=window.matchMedia('(prefers-color-scheme:dark)');if(mq.addEventListener)mq.addEventListener('change',recolorScene);
    recolorScene();animate();
  }
  function recolorScene(){var d=dark();if(gridGroup){gridGroup.children.forEach(function(o){o.material.color.set(d?0x4a5560:0x9aa3ae)})}}
  function buildBase(){
    if(gridGroup)scene.remove(gridGroup);
    var g=D.meta.grid;gridGroup=new THREE.Group();
    var pts=[],step=10;
    function seg(line){var p=drape(line,.05,.5,floorAt);for(var i=0;i+5<p.length;i+=3)pts.push(p[i],p[i+1],p[i+2],p[i+3],p[i+4],p[i+5])}   // grid lines sit on the column base
    for(var x=0;x<=g.nx;x+=step){seg([x,0,x,g.ny])}
    for(var z=0;z<=g.ny;z+=step){seg([0,z,g.nx,z])}
    var geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
    gridGroup.add(new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0x9aa3ae,transparent:true,opacity:.6})));
    scene.add(gridGroup);
    buildAxis();
  }
  function buildLines(){
    if(nfLine){scene.remove(nfLine);nfLine.traverse(function(o){if(o.geometry){o.geometry.dispose();o.material.dispose()}})}
    var m=D.meta,g=m.grid;
    // noise zone: a 20% opaque red slab from the column base (the plane below the terrain) up to the loss threshold
    var top=thrLoss()*H;
    nfLine=new THREE.Mesh(
      new THREE.BoxGeometry(g.nx,top,g.ny),
      new THREE.MeshBasicMaterial({color:0xE8222A,transparent:true,opacity:.2,depthWrite:false})
    );
    // faint outline along the edges of the zone, so the threshold height is easy to see
    nfLine.add(new THREE.LineSegments(new THREE.EdgesGeometry(nfLine.geometry),new THREE.LineBasicMaterial({color:0xE8222A,transparent:true,opacity:.4})));
    // lid: a brighter sheet at the threshold height, so the ceiling of the zone is easy to see
    var lid=new THREE.Mesh(new THREE.PlaneGeometry(g.nx,g.ny),new THREE.MeshBasicMaterial({color:0xE8222A,transparent:true,opacity:.2,side:THREE.DoubleSide,depthWrite:false}));
    lid.rotation.x=-Math.PI/2;lid.position.y=top/2;
    nfLine.add(lid);
    nfLine.position.set(g.nx/2,baseAt(0,0)+top/2,g.ny/2);
    nfLine.renderOrder=3;
    scene.add(nfLine);
  }
  function applyNf(){
    nfLine.visible=cur.nf;
    extras.forEach(function(o){if(o.userData.ring)o.visible=cur.nf});
    $('nf-l').style.display=cur.nf?'block':'none';
  }
  function buildSlider(){
    var s=D.meta.slider,el=$('yr'),tk=$('ticks');
    el.min=0;el.max=s.length-1;el.step=1;el.value=0;
    tk.innerHTML=s.map(function(x){return '<span>'+x.year+'</span>'}).join('');
    el.oninput=function(){setYear(s[+el.value].year)};
  }
  
  function buildPanel(){
    $('fire').value=cur.fire;
    $('fire').addEventListener('change',function(e){switchFire(e.target.value)});
    $('ramp').style.background='linear-gradient(90deg,'+STOPS_CSS[cur.pal]+')';

    // severity checkboxes
    [1,2,3].forEach(function(t){
      $('sev'+t).addEventListener('change',function(e){cur.sev[t]=e.target.checked;rebuild()});
      $('sevtxt'+t).textContent=LEG[t-1];
    });
    $('tgBelow').addEventListener('change',function(e){cur.below=e.target.checked;rebuild();buildMarkers()});
  
    // base map toggles

    // noise zone toggle
    $('tgNf').addEventListener('change',function(e){cur.nf=e.target.checked;applyNf()});
  
    // legend numbers under the color ramp
    var m=D.meta;
    $('rampMin').textContent=m.ndvi_ramp[0].toFixed(1);
    $('rampMax').textContent=m.ndvi_ramp[1].toFixed(1);
    $('rampMid').textContent=((m.ndvi_ramp[0]+m.ndvi_ramp[1])/2).toFixed(1);
  }
  
  var axis=[];
    function buildAxis(){//builds the axes and adds the lat and long labels
      axis.forEach(function(a){a.el.remove()});axis=[];
      var g=D.meta.grid,NLON=4,NLAT=4;   // how many labels on each axis
      function add(txt,v,cls){var el=document.createElement('div');el.className='lbl ax '+cls;el.textContent=txt;stage.appendChild(el);axis.push({el:el,v:v});return el}
      // axis titles, just outside the tick labels, so they move, rotate and zoom with the plot
      add('Longitude (°W)',new THREE.Vector3(g.nx/2,floorAt(g.nx/2,g.ny),g.ny+g.ny*.14),'ax-x').style.fontWeight='700';
      add('Latitude (°N)',new THREE.Vector3(g.nx+g.nx*.17,floorAt(g.nx,g.ny/2),g.ny/2),'ax-z').style.fontWeight='700';
      for(var i=0;i<NLON;i++){
        var x=(.06+.88*i/(NLON-1))*g.nx,L=g.lon0+(x-.5)/120;
        add(Math.abs(L).toFixed(2)+'°W',new THREE.Vector3(x,floorAt(x,g.ny),g.ny),'ax-x');
      }
      for(var j=0;j<NLAT;j++){
        var z=(.06+.88*j/(NLAT-1))*g.ny,A=g.lat0+(g.ny-z-.5)/120;
        add(A.toFixed(2)+'°N',new THREE.Vector3(g.nx,floorAt(g.nx,z),z),'ax-z');
      }
    }


    function buildMarkers(){
      markers.forEach(function(o){o.el.remove()});markers=[];
      if(!STUDY)return;
      var set=(STUDY_CELLS[cur.fire]||{})[cur.year];if(!set)return;
      Object.keys(set).forEach(function(k){
        var ix=set[k][0],iy=set[k][1];
        var c=D.cells.filter(function(c){return c.year===cur.year&&c.ix===ix&&c.iy===iy})[0];
        if(!c)return;
        var hh=hOf(c);                                          // top of that cell's bar
        var el=document.createElement('div');el.className='lbl mk';el.textContent=k;stage.appendChild(el);
        markers.push({el:el,v:new THREE.Vector3(ix+.5,cellGround(c)+hh+3,(D.meta.grid.ny-1-iy)+.5)});
      });
    }
  
  function setYear(y){
    cur.year=y;var s=D.meta.slider.filter(function(x){return x.year===y})[0];
    $('yrLabel').textContent=y+' · '+s.years_since_fire+' yr after fire';
    $('yr').value=D.meta.slider.indexOf(s);
    $('yrNote').textContent=(s.has_data&&s.note)?s.note:'';
    var nd=$('nodata');
    if(!s.has_data){nd.style.display='flex';nd.textContent=y+': '+(s.note||'no data')+'. '+FIRES[cur.fire].name+' has no usable summer GEDI data this year, so no columns are drawn.'}else nd.style.display='none';
    rebuild();stats();buildMarkers();setImagery();
  }
  
  // ---- lighting -------------------------------------------------------------------------------------------
  // Diffuse light: most of it comes from a bright sky dome (hemisphere light: white from above, grey from below),
  // so faces shade by how much sky they see. A weak sun from the south (key) casts soft, blurred shadows and a
  // weaker north-east fill keeps the two sides of a column you can see at once different shades.
  // Columns cast shadows but never receive them, so their NDVI colours stay true; only the ground darkens.
  var LIGHT={hemi:{i:.75,ground:.45},
             key:{az:192,el:44,i:.5},    // direction the light shines FROM: azimuth deg clockwise from north, elevation deg
             fill:{az:29,el:20,i:.15},
             shadow:{mapSize:1024,radius:5,bias:-.001}};   // coarse map sampled over a wide radius = soft penumbras
  var keyL,fillL;
  function dirFrom(az,el){   // unit vector pointing toward the light (x east, y up, z south)
    var a=az*Math.PI/180,e=el*Math.PI/180;return new THREE.Vector3(Math.sin(a)*Math.cos(e),Math.sin(e),-Math.cos(a)*Math.cos(e));
  }
  function buildLights(){
    var hemi=new THREE.HemisphereLight(0xffffff,0xffffff,LIGHT.hemi.i);hemi.groundColor.setScalar(LIGHT.hemi.ground);
    keyL=new THREE.DirectionalLight(0xffffff,LIGHT.key.i);fillL=new THREE.DirectionalLight(0xffffff,LIGHT.fill.i);
    keyL.castShadow=true;keyL.shadow.mapSize.set(LIGHT.shadow.mapSize,LIGHT.shadow.mapSize);
    keyL.shadow.radius=LIGHT.shadow.radius;keyL.shadow.bias=LIGHT.shadow.bias;keyL.shadow.normalBias=.04;
    scene.add(hemi,keyL,keyL.target,fillL,fillL.target);
    aimLights();
  }
  function aimLights(){   // point both lights at the middle of this fire and fit the shadow box around the scene
    var sc=D.base.scene,c=new THREE.Vector3((sc[0]+sc[2])/2,0,(sc[1]+sc[3])/2),R=Math.hypot(sc[2]-sc[0],sc[3]-sc[1])/2+10;
    [[keyL,LIGHT.key],[fillL,LIGHT.fill]].forEach(function(p){p[0].target.position.copy(c);p[0].position.copy(c).addScaledVector(dirFrom(p[1].az,p[1].el),400)});
    var sh=keyL.shadow.camera;sh.left=-R;sh.right=R;sh.top=R;sh.bottom=-R;sh.near=200;sh.far=600;sh.updateProjectionMatrix();
    keyL.shadow.needsUpdate=true;
  }

  // starting view: looking straight down on the fire, north up, zoomed to fit the grid and the MTBS perimeter.
  // Drag to tilt and rotate from there; "Reset view" comes back here.
  function homeView(){
    var g=D.meta.grid,sc=D.base.scene,w=stage.clientWidth,h=stage.clientHeight,span=Math.max(g.nx,g.ny);
    var cx=(sc[0]+sc[2])/2,cz=(sc[1]+sc[3])/2,sw=sc[2]-sc[0],sh=sc[3]-sc[1];
    var zoom=Math.min(span*.6/(sh/2),w/h*span*.6/(sw/2))/1.04;   // 4% margin
    // without damping, one update() applies and clears any leftover spin from an earlier drag; then place the camera
    controls.enableDamping=false;controls.update();
    var py=pivotY(cx,cz);
    controls.target.set(cx,py,cz);
    camera.position.set(cx,py+500,cz+.001);   // the tiny southward offset keeps north at the top of the screen
    camera.zoom=Math.max(controls.minZoom,Math.min(controls.maxZoom,zoom));camera.updateProjectionMatrix();
    camera.lookAt(controls.target);controls.update();controls.enableDamping=true;
  }

  // the camera rotates around a point at the top of the noise zone
  function pivotY(x,z){return baseAt(x,z)+thrLoss()*H}

  //change the fire using the toggle
  function switchFire(key){
    loadData(key).then(function(d){
      D=d;cur.fire=key;
      var g=D.meta.grid,cx=g.nx/2,cz=g.ny/2;
      buildTerrain();buildPerimeter();buildBase();buildLines();buildSlider();
      applyText();applyNf();recolorScene();
      onResize();
      homeView();aimLights();
      setIgnition();
      setYear(D.meta.slider.filter(function(s){return s.has_data})[0].year);
    });
  }
  
  function rebuild(){
    meshes.forEach(function(m){scene.remove(m);m.geometry.dispose();m.material.dispose()});meshes=[];cellsByMesh=[];
    extras.forEach(function(o){scene.remove(o);o.geometry.dispose();o.material.dispose()});extras=[];
    var m=D.meta,rp=m.ndvi_ramp,thrY=thrLoss()*H,rings=[];
    [1,2,3].forEach(function(t){
      if(!cur.sev[t])return;
      var cs=D.cells.filter(function(c){return c.year===cur.year&&c.tier===t&&(!cur.below||c.struct_beyond)});
      if(!cs.length)return;
      var st=ENC[t],clean=!!st.clean;   // clean outline (+ rings) instead of a three.js wireframe
      var geo=new THREE.BoxGeometry(1,1,1);geo.translate(0,.5,0);
      var mat=clean
        ? new THREE.MeshBasicMaterial({colorWrite:!!st.fill,transparent:!!st.fill,opacity:st.fill||1,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})
        : new THREE.MeshLambertMaterial();
      var im=new THREE.InstancedMesh(geo,mat,cs.length),dm=new THREE.Object3D();
      cs.forEach(function(c,i){
        dm.position.set(c.ix+.5,cellGround(c),(m.grid.ny-1-c.iy)+.5);dm.scale.set(cur.w,hOf(c),cur.w);dm.updateMatrix();im.setMatrixAt(i,dm.matrix);
        im.setColorAt(i,ramp((c.nr-rp[0])/(rp[1]-rp[0])));
      });
      im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;
      im.renderOrder=st.wire?1:0;
      im.castShadow=true;   // columns throw shadows on the ground but never receive them, so their NDVI colours stay true
      scene.add(im);meshes.push(im);cellsByMesh.push(cs);
      cs.forEach(function(c){if(hOf(c)>thrY)rings.push([c.ix+.5,(m.grid.ny-1-c.iy)+.5,cellGround(c)])});
      if(clean){var L=edgeLines(cs,m,rp,st.op,st.rings||0,st.cols||0,st.top||0);scene.add(L);extras.push(L);}
    });
    // a thin red ring around every column at exactly the threshold height (only columns that rise above the zone get one)
    if(rings.length){
      var rp2=[],hw=cur.w*1.03/2;
      rings.forEach(function(r){var x0=r[0]-hw,x1=r[0]+hw,z0=r[1]-hw,z1=r[1]+hw,y=r[2]+thrY;
        rp2.push(x0,y,z0,x1,y,z0, x1,y,z0,x1,y,z1, x1,y,z1,x0,y,z1, x0,y,z1,x0,y,z0)});
      var rg=new THREE.BufferGeometry();rg.setAttribute('position',new THREE.Float32BufferAttribute(rp2,3));
      var rl=new THREE.LineSegments(rg,new THREE.LineBasicMaterial({color:0xE8222A}));
      rl.userData.ring=true;rl.renderOrder=5;scene.add(rl);extras.push(rl);
    }
    if(nfLine)applyNf();
  }
  
  function stats(){
    var s=D.meta.summary&&D.meta.summary[cur.year];var el=$('stats');
    if(!s){el.innerHTML='<span class="stat">No usable data this year.</span>';return}
    
    var cs=D.cells.filter(function(c){return c.year===cur.year});
    var nb=cs.filter(function(c){return c.struct_beyond}).length;
    var pct=cs.length?Math.round(100*nb/cs.length):0;
  
    function share(t){
      var a=cs.filter(function(c){return c.tier===t});
      var b=a.filter(function(c){return c.struct_beyond}).length;
      return a.length?Math.round(100*b/a.length)+'%':'–';
    }
  
    el.innerHTML='<div class="stat"><b>'+s.burned_cells+'</b> burned cells · <b>'+s.reference_cells+'</b> reference cells</div>'+
    '<div class="stat">Median structural ratio (burned): <b>'+(+s.median_sr||0).toFixed(2)+'</b></div>'+
    '<div class="stat">Median NDVI ratio (burned): <b>'+(+s.median_nr||0).toFixed(2)+'</b></div>'+
    '<div class="stat">'+T().line+'</div>'+
    '<div class="stat"><b>'+pct+'%</b> of burned cells ('+nb+' of '+cs.length+') '+T().stat+'.</div>'+
    '<div class="stat">'+T().share+': high severity <b>'+share(1)+'</b> · moderate <b>'+share(2)+'</b> · low <b>'+share(3)+'</b></div>';
  }
  
  function cellKm(lat){var h=111.2/120,w=h*Math.cos(lat*Math.PI/180);return [w,h,w*h]} //this is an approximation
  
  function onMove(e){
    if(!meshes.length)return;
    var r=renderer.domElement.getBoundingClientRect();
    mouse.x=((e.clientX-r.left)/r.width)*2-1;mouse.y=-((e.clientY-r.top)/r.height)*2+1;
    raycaster.setFromCamera(mouse,camera);
    var hit=raycaster.intersectObjects(meshes,false)[0],tip=$('tip');
    if(!hit||hit.instanceId==null){tip.style.display='none';return}
    var c=cellsByMesh[meshes.indexOf(hit.object)][hit.instanceId],k=cellKm(c.lat);
    var floorTxt=STUDY?'':(c.struct_beyond?' · above the noise zone':' · inside the noise zone');   // hidden in study mode
    tip.innerHTML='<b>'+c.sev+' severity</b><br>Structural loss: '+Math.max(0,1-c.sr).toFixed(2)+' (ratio '+c.sr.toFixed(2)+')'+floorTxt+'<br>NDVI ratio: '+c.nr.toFixed(2)
      +'<br> Cell Center: '+Math.abs(c.lat).toFixed(3)+'°N, '+Math.abs(c.lon).toFixed(3)+'°W'
      +'<br>Cell spans '+k[0].toFixed(2)+' × '+k[1].toFixed(2)+' km ('+k[2].toFixed(2)+' km²)';
    tip.style.display='block';var sr=stage.getBoundingClientRect();
    tip.style.left=Math.min(e.clientX-sr.left+14,sr.width-240)+'px';tip.style.top=Math.max(4,e.clientY-sr.top+14)+'px';
  }
  function proj(v){var p=v.clone().project(camera);var w=stage.clientWidth,h=stage.clientHeight;return [(p.x*.5+.5)*w,(-p.y*.5+.5)*h]}
  function placeLabels(){
    markers.forEach(function(a){var p=proj(a.v);a.el.style.left=p[0]+'px';a.el.style.top=p[1]+'px'});
    axis.forEach(function(a){var p=proj(a.v);a.el.style.left=p[0]+'px';a.el.style.top=p[1]+'px'});
  }
  function onResize(){
    var w=stage.clientWidth,h=stage.clientHeight,span=Math.max(D.meta.grid.nx,D.meta.grid.ny);
    camera.left=-w/h*span*.6;camera.right=w/h*span*.6;camera.top=span*.6;camera.bottom=-span*.6;camera.updateProjectionMatrix();renderer.setSize(w,h);setLineRes();
  }
  function animate(){requestAnimationFrame(animate);controls.update();renderer.render(scene,camera);placeLabels()}
  })();
