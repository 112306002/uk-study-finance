// Orthographic miniature garden. Redraw only when the viewing angle changes.
export function createYard(host) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
  if (!gl) return null;
  const program = gl.createProgram();
  function shader(type, source) {
    const part = gl.createShader(type);
    gl.shaderSource(part, source);
    gl.compileShader(part);
    gl.attachShader(program, part);
    gl.deleteShader(part);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 point, normal, pigment;
    uniform float angle;
    varying vec3 color;
    void main(){
      float c=cos(angle), s=sin(angle);
      mat3 turn=mat3(c,0.,-s, 0.,1.,0., s,0.,c);
      vec3 p=turn*point;
      gl_Position=vec4(p.x,p.y*.974-p.z*.225,-(p.z*.974+p.y*.225)*.7,1.);
      vec3 n=turn*normal;
      float light=dot(n,normalize(vec3(-.55,.85,.55)));
      float shine=pow(max(0.,dot(n,normalize(vec3(-.35,.68,.72)))),14.);
      color=pigment*(.82+.19*light)+vec3(.09,.075,.065)*shine+
            vec3(.1,.065,.04)*max(0.,-n.y);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec3 color;
    void main(){gl_FragColor=vec4(color,1.);}
  `);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  const vertices = [], indices = [];
  // A flattened superellipsoid gives the plinth a rounded lip.
  function shape(hex, x, y, z, w, h, d, power = 1, tilt = 0, square = 1) {
    const rgb = [16, 8, 0].map(shift => ((hex >> shift) & 255) / 255);
    const base = vertices.length / 9;
    const pow = (v, k) => Math.sign(v) * Math.pow(Math.abs(v), k);
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI * (i / 12 - .5);
      const r = Math.cos(a), v = Math.sin(a);
      for (let j = 0; j <= 24; j++) {
        const b = j * Math.PI / 12, u = Math.cos(b), t = Math.sin(b);
        const nx = pow(u, 2-square) * pow(r, 2-power) / w, ny = pow(v, 2-power) / h, nz = pow(t, 2-square) * pow(r, 2-power) / d;
        const length = Math.hypot(nx, ny, nz);
        const dx = w*pow(u,square)*pow(r,power), dy = h*pow(v,power);
        const c = Math.cos(tilt), sn = Math.sin(tilt);
        vertices.push(x+c*dx-sn*dy, y+sn*dx+c*dy, z+d*pow(t,square)*pow(r,power),
          (c*nx-sn*ny)/length, (sn*nx+c*ny)/length, nz/length, ...rgb);
        if (i && j) {
          const k = base + i*25 + j;
          indices.push(k-26,k-1,k,k-26,k,k-25);
        }
      }
    }
  }
  shape(0xffcb91, 0,-.77,0,.94,.095,.58,.37);
  shape(0xffedbe, 0,-.685,0,.94,.055,.58,.38);
  shape(0xb7d995,-.54,-.57,-.24,.35,.19,.24);
  shape(0x93c6a3,.57,-.56,-.24,.33,.21,.25);
  function block(color,x,y,z,w,h,d,tilt=0) {
    shape(color,x,y,z,w,h,d,.23,tilt,.23);
  }
  // London Eye, with capsules around the rim.
  const brass = 0xe7ad69, blue = 0x548ad9, orange = 0xff7938;
  function rod(x,y,X,Y,z,r,color) {
    block(color,(x+X)/2,(y+Y)/2,z,Math.hypot(X-x,Y-y)/2+.003,r,r,Math.atan2(Y-y,X-x));
  }
  const cx = -.65, cy = -.02;
  for (let i=0; i<32; i++) {
    const a = i*Math.PI/16, b = a+Math.PI/16;
    const x = cx+.275*Math.cos(a), y = cy+.275*Math.sin(a);
    rod(x,y,cx+.275*Math.cos(b),cy+.275*Math.sin(b),-.34,.013,brass);
    if (i%4 === 0) rod(cx,cy,x,y,-.35,.007,0xf2c997);
    if (i%2 === 0) shape(0xf5ad62,x,y,-.32,.033,.033,.034);
  }
  for (const side of [-1,1]) rod(cx,cy,cx+side*.165,-.58,-.29,.021,brass);
  shape(blue,cx,cy,-.26,.05,.05,.04);

  // Sandstone clock tower and blue stepped spire.
  const tx = .717;
  block(0xffcd88,tx,-.31,-.315,.112,.32,.095);
  for (const dx of [-.06,0,.06]) block(0xc28655,tx+dx,-.28,-.214,.011,.226,.012);
  block(0xffe2af,tx,.098,-.31,.139,.134,.113);
  for (const y of [-.029,.23]) block(0xd59d65,tx,y,-.31,.154,.02,.13);
  shape(0xfff9e5,tx,.105,-.181,.101,.101,.019);
  rod(tx,.105,tx,.175,-.156,.01,0x644031);
  rod(tx,.105,tx+.055,.129,-.155,.01,0x644031);
  for (let i=0;i<12;i++) {
    const w = .142-.011*i;
    block(blue,tx,.26+.018*i,-.31,w,.013,w*.83);
  }
  shape(0xffac32,tx,.487,-.31,.027,.032,.027);

  // Climbing airliner, with a dotted path behind the tail.
  shape(0xffdb85,.32,.685,-.52,.184,.184,.07);
  for(let i=0;i<8;i++) {
    shape(0xcd874a,-.83+.09*i,.39+.052*i-.002*i*i,-.28,.025,.011,.011,1,.5-.04*i);
  }
  block(orange,-.19,.782,-.19,.045,.11,.022,.48);
  shape(0x80baff,.114,.667,-.17,.353,.096,.105,1,.21);
  shape(0xfffdf1,.11,.712,-.16,.36,.108,.112,1,.21);
  block(orange,-.192,.627,-.07,.062,.017,.056,.19);
  for (let i=0;i<4;i++) shape(blue,-.023+i*.083,.65+i*.018,-.047,.021,.021,.018);
  shape(blue,.364,.747,-.085,.049,.032,.043,1,.24);
  block(orange,.086,.565,.016,.09,.032,.111,.35);
  function cloud(x,y,size) {
    for (const [dx,dy,r] of [[-.14,0,.105],[0,.045,.15],[.15,0,.094]]) {
      shape(0xfffdf8,x+dx*size,y+dy*size,-.42,r*size,r*size,r*size);
    }
    shape(0xfffdf8,x,y-.04*size,-.42,.21*size,.07*size,.107*size);
  }
  cloud(-.49,.16,.59);

  for (const x of [-.75,.72]) {
    shape(0x75b68a,x,-.60,.12,.11,.105,.1);
    shape(0xc4df87,x*.86,-.604,.19,.08,.075,.08);
  }

  gl.useProgram(program);
  function buffer(target, values) {
    gl.bindBuffer(target, gl.createBuffer());
    gl.bufferData(target, values, gl.STATIC_DRAW);
  }
  buffer(gl.ARRAY_BUFFER, new Float32Array(vertices));
  buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices));
  ["point","normal","pigment"].forEach((name,i) => {
    const loc = gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc,3,gl.FLOAT,false,36,12*i);
  });
  const angle = gl.getUniformLocation(program,"angle");
  canvas.width = canvas.height = 640;
  gl.viewport(0,0,640,640);
  gl.enable(gl.DEPTH_TEST);
  let pending = false, yaw = 0;
  function draw() {
    pending = false;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(angle,yaw);
    gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
  }
  canvas.addEventListener("webglcontextlost", () => canvas.remove());
  host.prepend(canvas);
  draw();
  return value => {
    if (yaw === value || !canvas.isConnected) return;
    yaw = value;
    if (!pending) requestAnimationFrame(draw);
    pending = true;
  };
}
