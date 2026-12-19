import * as THREE from 'three';

// Water highlights and the dominant crack are mapped onto the current
// front face of the ribbon. Both cameras see the same world-space geometry.
export class SliceDetail {
  constructor(parent, count) {
    const g = new THREE.BufferGeometry();
    const n = (2 * count + 10) * 6;
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.color = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.color);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, side: THREE.DoubleSide,
      depthWrite: false, toneMapped: false
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  line(x, y, X, Y, w, endW, r, g, b, a) {
    const length = Math.hypot(X-x, Y-y);
    if (length < 1e-6) return;
    const nx = (Y-y) / length, ny = (x-X) / length;
    const i = this.cursor;
    this.pos.setXYZ(i, x+nx*w, y+ny*w, 18.17);
    this.pos.setXYZ(i+1, x-nx*w, y-ny*w, 18.17);
    this.pos.setXYZ(i+2, X+nx*endW, Y+ny*endW, 18.17);
    this.pos.setXYZ(i+3, X+nx*endW, Y+ny*endW, 18.17);
    this.pos.setXYZ(i+4, x-nx*w, y-ny*w, 18.17);
    this.pos.setXYZ(i+5, X-nx*endW, Y-ny*endW, 18.17);
    for (let j = i; j < i + 6; j++) this.color.setXYZW(j, r,g,b,a);
    this.cursor += 6;
  }

  update(geometry, length, film, flaw) {
    this.cursor = 0;
    const p = geometry.attributes.position;
    const N = p.count / 4 - 1;
    for (let i = 1; i <= N; i++) {
      const seal = film?.bond[i] || 0;
      if (seal <= 0.12) continue;
      const a = (i-1)*4+1, b = a+4;
      const x = p.getX(a), y = p.getY(a), X = p.getX(b), Y = p.getY(b);
      const w = 0.045 + 0.105 * seal;
      this.line(x,y,X,Y,w,w,0.055,0.48,0.61,0.28+0.55*seal);
      this.line(x-0.04,y,X-0.04,Y,w*0.27,w*0.15,0.85,1,1,0.8);
    }
    if (flaw?.crack > 0 && flaw.depth <= length) {
      const row = N * (1 - flaw.depth / length);
      const j = Math.min(N-1, Math.floor(row)), f = row-j;
      const edge = 4*j + (flaw.side > 0 ? 1 : 0);
      const other = 4*j + (flaw.side > 0 ? 0 : 1);
      const sx = p.getX(edge)*(1-f) + p.getX(edge+4)*f;
      const sy = p.getY(edge)*(1-f) + p.getY(edge+4)*f;
      const dx = p.getX(other)*(1-f) + p.getX(other+4)*f - sx;
      const dy = p.getY(other)*(1-f) + p.getY(other+4)*f - sy;
      let x = sx, y = sy;
      for (let i = 1; i <= 8; i++) {
        const t = Math.min(i/8, flaw.crack);
        const jag = 0.09 * Math.sin(34*t);
        const X = sx + dx*t - jag*dy, Y = sy + dy*t + jag*dx;
        const w = (0.04 + 0.12 * flaw.crack) * (1 - 0.7*t);
        this.line(x,y,X,Y,w,w*0.85,0.17,0.036,0.009,0.96);
        x = X; y = Y;
        if (t === flaw.crack) break;
      }
    }
    this.mesh.visible = this.cursor > 0;
    this.mesh.geometry.setDrawRange(0, this.cursor);
    this.pos.needsUpdate = this.color.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
