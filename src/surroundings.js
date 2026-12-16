import * as THREE from "three";

// 주변 환경 3D 시각화 모듈
// - 1동 앞 (+Z): 대구서부고 운동장 (육상 트랙, 축구장, 골대, 조례대·스탠드, 국기게양대)
// - 3동 뒤 (-Z): 초등학교 담벼락과 운동장 (+ 초등학교 교사 실루엣)
// - 동쪽 (+X): 평리중학교 운동장과 교정 (+ 교사·체육관·조경)
// - 서쪽 (-X): 왕복 6차선 대로(차선·횡단보도·가로등)와 고층 아파트 단지
//
// ★ 디자인 원칙
//   본교(1~4동)가 주인공이므로 주변 환경은 같은 다크 블루프린트/홀로그램 톤을 유지하되
//   채도와 밝기를 한 톤 낮춰 블룸(threshold 0.45)을 과하게 먹지 않도록 절제한다.
//   모든 메시는 raycast 를 비워 클릭/호버가 교실 선택을 방해하지 않게 한다.

const NOOP_RAYCAST = () => {};

function disableRaycast(obj) {
  obj.traverse((child) => {
    child.raycast = NOOP_RAYCAST;
  });
  return obj;
}

/** 반투명 매스 + 외곽선 상자 */
function addBox(
  parent,
  w,
  h,
  d,
  x,
  y,
  z,
  {
    fill = 0x16263d,
    fillOpacity = 0.28,
    edge = 0x3b6088,
    edgeOpacity = 0.45,
    depthWrite = false,
  } = {}
) {
  const geom = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshBasicMaterial({
    color: fill,
    transparent: true,
    opacity: fillOpacity,
    depthWrite,
    fog: true,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);

  if (edge && edgeOpacity > 0) {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom),
      new THREE.LineBasicMaterial({
        color: edge,
        transparent: true,
        opacity: edgeOpacity,
        depthWrite: false,
        fog: true,
      })
    );
    mesh.add(edges);
  }

  parent.add(mesh);
  return mesh;
}

/** 바닥 평면 사각형 */
function addFlatRect(parent, w, d, x, z, y, color, opacity = 0.55) {
  const geom = new THREE.PlaneGeometry(w, d);
  geom.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** 선분 묶음 (pairs of [x, y, z]) */
function addSegments(parent, flatPositions, color, opacity = 0.55) {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(flatPositions, 3)
  );
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    fog: true,
  });
  const lines = new THREE.LineSegments(geom, mat);
  parent.add(lines);
  return lines;
}

/** 닫힌 폴리라인 (points: [x, y, z][]) */
function addLoop(parent, points, color, opacity = 0.55) {
  const pos = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }
  return addSegments(parent, pos, color, opacity);
}

/** 타원/트랙(스타디움) 한 바퀴 점 생성. axis='x' 면 가로로 긴 트랙, 'z' 면 세로로 긴 트랙 */
function stadiumPoints(cx, cz, y, straightLen, radius, axis = "x", segs = 24) {
  const pts = [];
  const half = straightLen / 2;
  if (axis === "x") {
    // 오른쪽 반원 (-PI/2 -> +PI/2)
    for (let i = 0; i <= segs; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / segs;
      pts.push([cx + half + Math.cos(a) * radius, y, cz + Math.sin(a) * radius]);
    }
    // 왼쪽 반원 (+PI/2 -> +3PI/2)
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / segs;
      pts.push([cx - half + Math.cos(a) * radius, y, cz + Math.sin(a) * radius]);
    }
  } else {
    // 아래(+Z) 반원 (0 -> PI)
    for (let i = 0; i <= segs; i++) {
      const a = (Math.PI * i) / segs;
      pts.push([cx + Math.cos(a) * radius, y, cz + half + Math.sin(a) * radius]);
    }
    // 위(-Z) 반원 (PI -> 2PI)
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI + (Math.PI * i) / segs;
      pts.push([cx + Math.cos(a) * radius, y, cz - half + Math.sin(a) * radius]);
    }
  }
  return pts;
}

/** 육상 트랙(다중 레인) + 안쪽 축구장 라인 + 3D 골대 */
function addTrackAndField(
  parent,
  {
    cx,
    cz,
    straightLen,
    innerR,
    outerR,
    lanes = 4,
    axis = "x",
    trackColor = 0xb46a2c,
    turfColor = 0x0d2824,
    lineColor = 0x86c5b8,
    goals = true,
  }
) {
  const yBase = 0.08;
  const yLine = 0.14;

  // 트랙 레인 선
  for (let i = 0; i <= lanes; i++) {
    const r = innerR + ((outerR - innerR) * i) / lanes;
    const isOuter = i === 0 || i === lanes;
    addLoop(
      parent,
      stadiumPoints(cx, cz, yLine, straightLen, r, axis),
      trackColor,
      isOuter ? 0.62 : 0.3
    );
  }

  // 안쪽 잔디/필드 사각형
  const fieldLong = straightLen * 0.96;
  const fieldShort = innerR * 1.52;
  const fw = axis === "x" ? fieldLong : fieldShort;
  const fd = axis === "x" ? fieldShort : fieldLong;
  addFlatRect(parent, fw, fd, cx, cz, yBase + 0.02, turfColor, 0.52);

  // 축구장 외곽선 + 하프라인 + 페널티 박스 + 센터서클
  const hw = fw / 2;
  const hd = fd / 2;
  const segs = [];
  const pushSeg = (x1, z1, x2, z2) =>
    segs.push(x1, yLine, z1, x2, yLine, z2);

  // 외곽
  pushSeg(cx - hw, cz - hd, cx + hw, cz - hd);
  pushSeg(cx + hw, cz - hd, cx + hw, cz + hd);
  pushSeg(cx + hw, cz + hd, cx - hw, cz + hd);
  pushSeg(cx - hw, cz + hd, cx - hw, cz - hd);

  // 센터서클
  const circleR = Math.min(fw, fd) * 0.16;
  const cSegs = 28;
  for (let i = 0; i < cSegs; i++) {
    const a1 = (Math.PI * 2 * i) / cSegs;
    const a2 = (Math.PI * 2 * (i + 1)) / cSegs;
    pushSeg(
      cx + Math.cos(a1) * circleR,
      cz + Math.sin(a1) * circleR,
      cx + Math.cos(a2) * circleR,
      cz + Math.sin(a2) * circleR
    );
  }

  if (axis === "x") {
    // 하프라인
    pushSeg(cx, cz - hd, cx, cz + hd);
    // 좌우 페널티 박스
    const pbW = fw * 0.16;
    const pbH = fd * 0.56;
    for (const dir of [-1, 1]) {
      const gx = cx + dir * hw;
      const ix = gx - dir * pbW;
      pushSeg(gx, cz - pbH / 2, ix, cz - pbH / 2);
      pushSeg(ix, cz - pbH / 2, ix, cz + pbH / 2);
      pushSeg(ix, cz + pbH / 2, gx, cz + pbH / 2);
    }
  } else {
    // 하프라인
    pushSeg(cx - hw, cz, cx + hw, cz);
    // 상하 페널티 박스
    const pbD = fd * 0.16;
    const pbW = fw * 0.56;
    for (const dir of [-1, 1]) {
      const gz = cz + dir * hd;
      const iz = gz - dir * pbD;
      pushSeg(cx - pbW / 2, gz, cx - pbW / 2, iz);
      pushSeg(cx - pbW / 2, iz, cx + pbW / 2, iz);
      pushSeg(cx + pbW / 2, iz, cx + pbW / 2, gz);
    }
  }
  addSegments(parent, segs, lineColor, 0.5);

  // 3D 축구 골대
  if (goals) {
    const gSegs = [];
    const gH = 3.2;
    const gSpan = Math.min(fw, fd) * 0.22;
    const gDepth = 2.0;
    const push3 = (x1, y1, z1, x2, y2, z2) =>
      gSegs.push(x1, y1, z1, x2, y2, z2);

    if (axis === "x") {
      for (const dir of [-1, 1]) {
        const x0 = cx + dir * hw;
        const x1 = x0 + dir * gDepth;
        const zA = cz - gSpan / 2;
        const zB = cz + gSpan / 2;
        // 앞 기둥 + 크로스바
        push3(x0, 0.1, zA, x0, gH, zA);
        push3(x0, 0.1, zB, x0, gH, zB);
        push3(x0, gH, zA, x0, gH, zB);
        // 뒤 프레임
        push3(x0, gH, zA, x1, gH * 0.85, zA);
        push3(x0, gH, zB, x1, gH * 0.85, zB);
        push3(x1, gH * 0.85, zA, x1, gH * 0.85, zB);
        push3(x1, 0.1, zA, x1, gH * 0.85, zA);
        push3(x1, 0.1, zB, x1, gH * 0.85, zB);
      }
    } else {
      for (const dir of [-1, 1]) {
        const z0 = cz + dir * hd;
        const z1 = z0 + dir * gDepth;
        const xA = cx - gSpan / 2;
        const xB = cx + gSpan / 2;
        push3(xA, 0.1, z0, xA, gH, z0);
        push3(xB, 0.1, z0, xB, gH, z0);
        push3(xA, gH, z0, xB, gH, z0);
        push3(xA, gH, z0, xA, gH * 0.85, z1);
        push3(xB, gH, z0, xB, gH * 0.85, z1);
        push3(xA, gH * 0.85, z1, xB, gH * 0.85, z1);
        push3(xA, 0.1, z1, xA, gH * 0.85, z1);
        push3(xB, 0.1, z1, xB, gH * 0.85, z1);
      }
    }
    addSegments(parent, gSegs, 0xb8d8e8, 0.65);
  }
}

/** 간이 농구장 라인 */
function addBasketballCourt(parent, cx, cz, w, d) {
  const y = 0.14;
  addFlatRect(parent, w, d, cx, cz, 0.09, 0x162b3a, 0.45);
  const hw = w / 2;
  const hd = d / 2;
  const segs = [
    cx - hw, y, cz - hd, cx + hw, y, cz - hd,
    cx + hw, y, cz - hd, cx + hw, y, cz + hd,
    cx + hw, y, cz + hd, cx - hw, y, cz + hd,
    cx - hw, y, cz + hd, cx - hw, y, cz - hd,
    cx - hw, y, cz, cx + hw, y, cz,
  ];
  addSegments(parent, segs, 0x5ea2c6, 0.55);
}

/** 담벼락 + 기둥 + 상단 철제 펜스 */
function addBoundaryWall(
  parent,
  x1,
  z1,
  x2,
  z2,
  {
    baseH = 2.6,
    fenceH = 2.0,
    thickness = 0.9,
    pillarStep = 12,
    wallFill = 0x1c2b3e,
    wallEdge = 0x5282a8,
    fenceColor = 0x6ea4cc,
  } = {}
) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(dx, dz); // z축 기준 회전

  const wallGroup = new THREE.Group();
  wallGroup.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  wallGroup.rotation.y = angle;

  // 하단 콘크리트/벽돌 담장 본체
  addBox(wallGroup, thickness, baseH, len, 0, baseH / 2, 0, {
    fill: wallFill,
    fillOpacity: 0.55,
    edge: wallEdge,
    edgeOpacity: 0.62,
    depthWrite: true,
  });

  // 기둥 + 상단 펜스 수평/수직 바
  const count = Math.max(2, Math.round(len / pillarStep));
  const fSegs = [];
  const totalH = baseH + fenceH;

  // 펜스 상단·중단 가로바
  fSegs.push(0, totalH, -len / 2, 0, totalH, len / 2);
  fSegs.push(0, baseH + fenceH * 0.5, -len / 2, 0, baseH + fenceH * 0.5, len / 2);

  for (let i = 0; i <= count; i++) {
    const lz = -len / 2 + (len * i) / count;
    addBox(
      wallGroup,
      thickness * 1.45,
      baseH + 0.5,
      thickness * 1.45,
      0,
      (baseH + 0.5) / 2,
      lz,
      {
        fill: wallFill,
        fillOpacity: 0.72,
        edge: fenceColor,
        edgeOpacity: 0.7,
        depthWrite: true,
      }
    );
    fSegs.push(0, baseH, lz, 0, totalH, lz);
  }

  // 세로 펜스 창살 (간격 2.4)
  const barCount = Math.floor(len / 2.4);
  for (let i = 1; i < barCount; i++) {
    const lz = -len / 2 + (len * i) / barCount;
    fSegs.push(0, baseH, lz, 0, totalH, lz);
  }

  addSegments(wallGroup, fSegs, fenceColor, 0.42);
  parent.add(wallGroup);
}

/** 스타일화된 홀로그램 수목(나무) — 공유 지오메트리로 경량화 */
const TREE_TRUNK_GEOM = new THREE.CylinderGeometry(0.28, 0.42, 2.6, 5);
const TREE_CROWN_GEOM = new THREE.IcosahedronGeometry(2.3, 0);
const TREE_CROWN_EDGES = new THREE.EdgesGeometry(TREE_CROWN_GEOM);
const TREE_TRUNK_MAT = new THREE.MeshBasicMaterial({
  color: 0x3b4d5e,
  transparent: true,
  opacity: 0.55,
  fog: true,
});
const TREE_CROWN_MAT = new THREE.MeshBasicMaterial({
  color: 0x113d36,
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
  fog: true,
});
const TREE_EDGE_MAT = new THREE.LineBasicMaterial({
  color: 0x2ea085,
  transparent: true,
  opacity: 0.48,
  depthWrite: false,
  fog: true,
});

function addTree(parent, x, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);

  const trunk = new THREE.Mesh(TREE_TRUNK_GEOM, TREE_TRUNK_MAT);
  trunk.position.y = 1.3;
  g.add(trunk);

  const crown = new THREE.Mesh(TREE_CROWN_GEOM, TREE_CROWN_MAT);
  crown.position.y = 4.1;
  crown.rotation.y = (x * 13 + z * 7) % 6.28;
  crown.add(new THREE.LineSegments(TREE_CROWN_EDGES, TREE_EDGE_MAT));
  g.add(crown);

  parent.add(g);
}

/** 고층 아파트 동 (층별 라인 + 옥탑 + 은은한 세대 창문 띠) */
function addApartmentTower(parent, { x, z, w, d, floors, angle = 0 }) {
  const floorH = 3.4;
  const h = floors * floorH;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = angle;

  // 건물 본체 (어두운 네이비-슬레이트 유리 매스)
  addBox(g, w, h, d, 0, h / 2, 0, {
    fill: 0x0e1c33,
    fillOpacity: 0.72,
    edge: 0x4b74a8,
    edgeOpacity: 0.5,
    depthWrite: true,
  });

  // 옥탑 기계실/계단실
  addBox(g, w * 0.34, 4.2, d * 0.56, 0, h + 2.1, 0, {
    fill: 0x132642,
    fillOpacity: 0.72,
    edge: 0x5d89c2,
    edgeOpacity: 0.45,
    depthWrite: true,
  });

  // 층별 수평 슬래브 라인 + 세로 분절 라인
  const hw = w / 2 + 0.06;
  const hd = d / 2 + 0.06;
  const linePos = [];
  const winPos = [];

  for (let f = 1; f < floors; f++) {
    const fy = f * floorH;
    // 4면 수평 띠 (2층마다 그려 깔끔하게)
    if (f % 2 === 0) {
      linePos.push(-hw, fy, -hd, hw, fy, -hd);
      linePos.push(hw, fy, -hd, hw, fy, hd);
      linePos.push(hw, fy, hd, -hw, fy, hd);
      linePos.push(-hw, fy, hd, -hw, fy, -hd);
    }

    // 동쪽(학교 방향, +X) 및 남/북 외벽에 은은한 창문 빛 줄무늬 (결정적 의사난수)
    const cols = Math.max(2, Math.floor(d / 6.5));
    for (let c = 0; c < cols; c++) {
      const seed = Math.sin(x * 12.9 + z * 4.1 + f * 31.7 + c * 17.3) * 43758.5453;
      const frac = seed - Math.floor(seed);
      if (frac > 0.62) {
        const z0 = -d / 2 + ((c + 0.2) * d) / cols;
        const z1 = -d / 2 + ((c + 0.8) * d) / cols;
        const wy = fy - floorH * 0.42;
        winPos.push(hw + 0.05, wy, z0, hw + 0.05, wy, z1);
      }
    }
  }

  // 호수 구분 세로선 (동쪽 면)
  const units = Math.max(2, Math.round(d / 14));
  for (let u = 1; u < units; u++) {
    const lz = -d / 2 + (d * u) / units;
    linePos.push(hw, 0, lz, hw, h, lz);
    linePos.push(-hw, 0, lz, -hw, h, lz);
  }

  addSegments(g, linePos, 0x3a618f, 0.34);
  if (winPos.length) {
    addSegments(g, winPos, 0x7cb6e8, 0.42);
  }

  parent.add(g);
}

/** 학교 외부 건물 실루엣 (초등학교 / 평리중학교 교사) */
function addNeighborBuilding(
  parent,
  { x, z, w, d, floors = 4, fill = 0x13233b, edge = 0x4f7eb3 }
) {
  const floorH = 5.4;
  const h = floors * floorH;

  addBox(parent, w, h, d, x, h / 2, z, {
    fill,
    fillOpacity: 0.42,
    edge,
    edgeOpacity: 0.48,
    depthWrite: true,
  });

  // 층별 가로선
  const hw = w / 2 + 0.06;
  const hd = d / 2 + 0.06;
  const segs = [];
  for (let f = 1; f < floors; f++) {
    const fy = f * floorH;
    segs.push(x - hw, fy, z - hd, x + hw, fy, z - hd);
    segs.push(x + hw, fy, z - hd, x + hw, fy, z + hd);
    segs.push(x + hw, fy, z + hd, x - hw, fy, z + hd);
    segs.push(x - hw, fy, z + hd, x - hw, fy, z - hd);
  }
  addSegments(parent, segs, edge, 0.3);
}

/**
 * 4방향 주변 환경 전체를 생성한다.
 * @param {{ x: [number, number], z: [number, number] }} bounds rooms.json 의 meta.bounds (cm)
 * @param {number} scale cm -> world unit 변환 비율 (0.02)
 */
export function createSurroundings(bounds, scale = 0.02) {
  const group = new THREE.Group();
  group.name = "surroundings";

  const minX = bounds.x[0] * scale; // ~ -77.1
  const maxX = bounds.x[1] * scale; // ~ +77.1
  const minZ = bounds.z[0] * scale; // ~ -75.4
  const maxZ = bounds.z[1] * scale; // ~ +75.4

  // =========================================================================
  // 1. 1동 앞 (+Z): 대구서부고등학교 운동장
  // =========================================================================
  {
    const fieldGroup = new THREE.Group();
    const cz = maxZ + 72; // ~ +147
    const cx = 0;

    // 운동장 마사토/모래톤 베이스
    addFlatRect(fieldGroup, 162, 122, cx, cz, 0.03, 0x261f16, 0.62);
    addLoop(
      fieldGroup,
      [
        [cx - 81, 0.1, cz - 61],
        [cx + 81, 0.1, cz - 61],
        [cx + 81, 0.1, cz + 61],
        [cx - 81, 0.1, cz + 61],
      ],
      0x9a6b3b,
      0.42
    );

    // 육상 트랙 + 축구장 + 골대
    addTrackAndField(fieldGroup, {
      cx,
      cz: cz + 6,
      straightLen: 66,
      innerR: 26,
      outerR: 38,
      lanes: 4,
      axis: "x",
      trackColor: 0xc27632,
      turfColor: 0x0d2b24,
      lineColor: 0x7dd3c0,
      goals: true,
    });

    // 조례대 & 스탠드 (1동 바로 앞, 운동장 북쪽 변)
    const standZ = maxZ + 11;
    for (let step = 0; step < 3; step++) {
      addBox(
        fieldGroup,
        96,
        0.7,
        2.2,
        0,
        0.35 + step * 0.65,
        standZ - step * 2.1,
        {
          fill: 0x1b2b42,
          fillOpacity: 0.55,
          edge: 0x5c8ab5,
          edgeOpacity: 0.45,
          depthWrite: true,
        }
      );
    }
    // 중앙 조례대 본체 + 차양 지붕
    addBox(fieldGroup, 14, 2.2, 6, 0, 1.1, standZ + 1.5, {
      fill: 0x223654,
      fillOpacity: 0.68,
      edge: 0x7ab0de,
      edgeOpacity: 0.6,
      depthWrite: true,
    });
    addBox(fieldGroup, 15, 0.4, 6.8, 0, 5.4, standZ + 1.5, {
      fill: 0x263f63,
      fillOpacity: 0.55,
      edge: 0x7ab0de,
      edgeOpacity: 0.55,
    });
    // 조례대 기둥 4개
    const pSegs = [];
    for (const px of [-6.5, 6.5]) {
      for (const pz of [standZ - 1.2, standZ + 4.2]) {
        pSegs.push(px, 2.2, pz, px, 5.2, pz);
      }
    }
    addSegments(fieldGroup, pSegs, 0x7ab0de, 0.55);

    // 국기게양대 (3개 깃대)
    const flagSegs = [];
    for (let i = -1; i <= 1; i++) {
      const fx = 22 + i * 3.4;
      const fh = i === 0 ? 13 : 11.2;
      flagSegs.push(fx, 0.1, standZ + 1, fx, fh, standZ + 1);
      // 작은 깃발 윤곽
      flagSegs.push(fx, fh - 0.2, standZ + 1, fx + 2.6, fh - 0.7, standZ + 1);
      flagSegs.push(fx + 2.6, fh - 0.7, standZ + 1, fx, fh - 1.8, standZ + 1);
    }
    addSegments(fieldGroup, flagSegs, 0x9acae8, 0.6);

    // 운동장 동쪽 모퉁이 간이 농구장
    addBasketballCourt(fieldGroup, 62, cz - 42, 24, 16);

    // 운동장 남쪽·서쪽 수목열
    for (let tx = -76; tx <= 76; tx += 19) {
      addTree(fieldGroup, tx, cz + 57, 0.95);
    }
    for (let tz = maxZ + 22; tz <= cz + 44; tz += 22) {
      addTree(fieldGroup, -77, tz, 0.9);
    }

    group.add(fieldGroup);
  }

  // =========================================================================
  // 2. 3동 뒤 (-Z): 초등학교 담벼락과 운동장 (+ 초등학교 교사)
  // =========================================================================
  {
    const elemGroup = new THREE.Group();
    const wallZ = minZ - 8.5; // ~ -84

    // 초등학교 경계 담벼락 (3동 뒤편을 따라 길게)
    addBoundaryWall(elemGroup, minX - 4, wallZ, maxX + 8, wallZ, {
      baseH: 2.8,
      fenceH: 2.2,
      pillarStep: 12,
      wallFill: 0x1b2c44,
      wallEdge: 0x5696c4,
      fenceColor: 0x7cb8e0,
    });

    // 담벼락 뒤 가로수
    for (let tx = minX + 4; tx <= maxX; tx += 16) {
      addTree(elemGroup, tx, wallZ - 4.2, 0.85);
    }

    // 초등학교 운동장 베이스
    const playZ = wallZ - 48; // ~ -132
    addFlatRect(elemGroup, 158, 82, 2, playZ, 0.03, 0x221d16, 0.56);
    addLoop(
      elemGroup,
      [
        [-77, 0.1, playZ - 41],
        [81, 0.1, playZ - 41],
        [81, 0.1, playZ + 41],
        [-77, 0.1, playZ + 41],
      ],
      0x4e7ea6,
      0.35
    );

    // 초등학교 아담한 3레인 트랙 + 미니 축구/피구장
    addTrackAndField(elemGroup, {
      cx: 0,
      cz: playZ + 2,
      straightLen: 48,
      innerR: 18,
      outerR: 26,
      lanes: 3,
      axis: "x",
      trackColor: 0xa46c38,
      turfColor: 0x0f282a,
      lineColor: 0x6cb8cf,
      goals: true,
    });

    // 초등학교 운동장 구령대 / 놀이기구 실루엣
    addBox(elemGroup, 10, 1.6, 4.5, 0, 0.8, playZ - 35, {
      fill: 0x1b2d45,
      fillOpacity: 0.55,
      edge: 0x598cb8,
      edgeOpacity: 0.45,
      depthWrite: true,
    });
    // 철봉·정글짐 와이어프레임 (서쪽 구석)
    const gymSegs = [];
    for (let i = 0; i < 4; i++) {
      const gx = -64 + i * 3.2;
      const gh = 2.4 + (i % 2) * 0.7;
      gymSegs.push(gx, 0.1, playZ + 22, gx, gh, playZ + 22);
      if (i < 3) {
        gymSegs.push(gx, gh, playZ + 22, gx + 3.2, gh, playZ + 22);
      }
    }
    addSegments(elemGroup, gymSegs, 0x6eaed4, 0.52);

    // 초등학교 교사 실루엣 (운동장 너머 북쪽, 3층)
    addNeighborBuilding(elemGroup, {
      x: 2,
      z: playZ - 58,
      w: 112,
      d: 20,
      floors: 3,
      fill: 0x122238,
      edge: 0x4884b5,
    });
    addNeighborBuilding(elemGroup, {
      x: -44,
      z: playZ - 36,
      w: 22,
      d: 24,
      floors: 3,
      fill: 0x122238,
      edge: 0x4884b5,
    });

    group.add(elemGroup);
  }

  // =========================================================================
  // 3. 동쪽 (+X): 평리중학교 운동장과 교정
  // =========================================================================
  {
    const midGroup = new THREE.Group();
    const wallX = maxX + 9.5; // ~ +86.6

    // 서부고 ↔ 평리중학교 경계 담장
    addBoundaryWall(midGroup, wallX, minZ - 8, wallX, maxZ + 38, {
      baseH: 2.4,
      fenceH: 1.8,
      pillarStep: 14,
      wallFill: 0x1b2740,
      wallEdge: 0x5d6eb0,
      fenceColor: 0x7b8fd4,
    });

    // 평리중학교 전체 교지 베이스
    const campusX = wallX + 78; // ~ +164.6
    addFlatRect(midGroup, 152, 206, campusX, 6, 0.025, 0x111a2c, 0.52);
    addLoop(
      midGroup,
      [
        [wallX + 2, 0.1, -97],
        [wallX + 154, 0.1, -97],
        [wallX + 154, 0.1, 109],
        [wallX + 2, 0.1, 109],
      ],
      0x5866a8,
      0.34
    );

    // 평리중학교 운동장 (남서측, 서부고 동쪽에서 바로 보임)
    const mfX = wallX + 46; // ~ +132.6
    const mfZ = 42;
    addFlatRect(midGroup, 78, 114, mfX, mfZ, 0.04, 0x241e17, 0.58);
    addTrackAndField(midGroup, {
      cx: mfX,
      cz: mfZ,
      straightLen: 46,
      innerR: 19,
      outerR: 27,
      lanes: 3,
      axis: "z",
      trackColor: 0xb06d34,
      turfColor: 0x0e2824,
      lineColor: 0x76b8b0,
      goals: true,
    });

    // 평리중학교 교사 (ㄱ자 본관 + 동관 + 체육관)
    // 북측 본관 (4층)
    addNeighborBuilding(midGroup, {
      x: wallX + 74,
      z: -68,
      w: 118,
      d: 20,
      floors: 4,
      fill: 0x161f3b,
      edge: 0x6b7bc7,
    });
    // 동측 별관 (4층)
    addNeighborBuilding(midGroup, {
      x: wallX + 123,
      z: -12,
      w: 20,
      d: 92,
      floors: 4,
      fill: 0x161f3b,
      edge: 0x6b7bc7,
    });
    // 남동측 체육관/강당
    addNeighborBuilding(midGroup, {
      x: wallX + 118,
      z: 68,
      w: 32,
      d: 36,
      floors: 3,
      fill: 0x192342,
      edge: 0x7888d4,
    });

    // 평리중학교 교정(중앙 광장 + 산책로 + 화단 + 수목)
    const plazaX = wallX + 54;
    const plazaZ = -34;
    addFlatRect(midGroup, 76, 36, plazaX, plazaZ, 0.06, 0x132436, 0.55);
    // 교정 십자 보행로 + 중앙 원형 화단
    const pSegs = [
      plazaX - 38, 0.12, plazaZ, plazaX + 38, 0.12, plazaZ,
      plazaX, 0.12, plazaZ - 18, plazaX, 0.12, plazaZ + 18,
    ];
    const rPlanter = 6.5;
    for (let i = 0; i < 20; i++) {
      const a1 = (Math.PI * 2 * i) / 20;
      const a2 = (Math.PI * 2 * (i + 1)) / 20;
      pSegs.push(
        plazaX + Math.cos(a1) * rPlanter, 0.14, plazaZ + Math.sin(a1) * rPlanter,
        plazaX + Math.cos(a2) * rPlanter, 0.14, plazaZ + Math.sin(a2) * rPlanter
      );
    }
    addSegments(midGroup, pSegs, 0x6f84c9, 0.45);

    // 교정 수목 배치
    const treeSpots = [
      [plazaX - 24, plazaZ - 11],
      [plazaX - 24, plazaZ + 11],
      [plazaX + 24, plazaZ - 11],
      [plazaX + 24, plazaZ + 11],
      [plazaX, plazaZ],
      [wallX + 6, -40],
      [wallX + 6, -15],
      [wallX + 6, 15],
      [wallX + 6, 45],
      [wallX + 6, 75],
      [wallX + 94, 48],
      [wallX + 94, 88],
    ];
    for (const [tx, tz] of treeSpots) {
      addTree(midGroup, tx, tz, 0.95);
    }

    group.add(midGroup);
  }

  // =========================================================================
  // 4. 서쪽 (-X): 왕복 6차선 대로와 고층 아파트 단지
  // =========================================================================
  {
    const westGroup = new THREE.Group();
    const roadCenterX = minX - 38; // ~ -115
    const roadW = 36;
    const roadLen = 420;
    const roadZ0 = -205;
    const roadZ1 = 215;

    // 아스팔트 도로면
    addFlatRect(westGroup, roadW, roadLen, roadCenterX, 5, 0.04, 0x0b111d, 0.85);

    // 양쪽 보도 (인도)
    const curbOffset = roadW / 2 + 2.8;
    addBox(westGroup, 5.2, 0.45, roadLen, roadCenterX + curbOffset, 0.22, 5, {
      fill: 0x182538,
      fillOpacity: 0.7,
      edge: 0x456585,
      edgeOpacity: 0.45,
      depthWrite: true,
    });
    addBox(westGroup, 5.2, 0.45, roadLen, roadCenterX - curbOffset, 0.22, 5, {
      fill: 0x182538,
      fillOpacity: 0.7,
      edge: 0x456585,
      edgeOpacity: 0.45,
      depthWrite: true,
    });

    // 교문 진입로 (서쪽 대로 -> 서부고 부지)
    addFlatRect(westGroup, 16, 18, roadCenterX + roadW / 2 + 11, 36, 0.06, 0x132033, 0.7);

    // 중앙선 (노란색 복선)
    const yellowSegs = [
      roadCenterX - 0.55, 0.12, roadZ0, roadCenterX - 0.55, 0.12, roadZ1,
      roadCenterX + 0.55, 0.12, roadZ0, roadCenterX + 0.55, 0.12, roadZ1,
    ];
    addSegments(westGroup, yellowSegs, 0xd4a024, 0.62);

    // 차선 (점선, 편도 3차선 = 왕복 6차선) + 도로 가장자리 실선
    const whiteSegs = [];
    // 가장자리 실선
    whiteSegs.push(
      roadCenterX - roadW / 2 + 0.8, 0.12, roadZ0,
      roadCenterX - roadW / 2 + 0.8, 0.12, roadZ1
    );
    whiteSegs.push(
      roadCenterX + roadW / 2 - 0.8, 0.12, roadZ0,
      roadCenterX + roadW / 2 - 0.8, 0.12, roadZ1
    );
    // 점선 차선
    const laneOffsets = [-12, -6, 6, 12];
    for (const lo of laneOffsets) {
      for (let z = roadZ0 + 4; z < roadZ1 - 6; z += 14) {
        whiteSegs.push(
          roadCenterX + lo, 0.12, z,
          roadCenterX + lo, 0.12, z + 6.5
        );
      }
    }
    addSegments(westGroup, whiteSegs, 0x8eaac7, 0.45);

    // 횡단보도 2곳 (교문 앞 z=36, 북쪽 교차점 z=-60)
    for (const cz of [36, -60]) {
      for (let sx = -roadW / 2 + 2.4; sx <= roadW / 2 - 2.4; sx += 3.2) {
        addFlatRect(westGroup, 1.5, 8.5, roadCenterX + sx, cz, 0.11, 0x9ab8d6, 0.46);
      }
    }

    // 가로등 (양쪽 보도 따라 배치)
    const lampSegs = [];
    const lampHeadGeom = new THREE.BoxGeometry(1.4, 0.35, 0.6);
    const lampHeadMat = new THREE.MeshBasicMaterial({
      color: 0xd8c89c,
      transparent: true,
      opacity: 0.72,
      fog: true,
    });
    for (let lz = -175; lz <= 185; lz += 40) {
      for (const side of [-1, 1]) {
        const lx = roadCenterX + side * (roadW / 2 + 2.6);
        const armEnd = lx - side * 3.4;
        lampSegs.push(lx, 0.45, lz, lx, 11.5, lz);
        lampSegs.push(lx, 11.5, lz, armEnd, 12.1, lz);

        const head = new THREE.Mesh(lampHeadGeom, lampHeadMat);
        head.position.set(armEnd, 12.0, lz);
        westGroup.add(head);
      }
    }
    addSegments(westGroup, lampSegs, 0x62809e, 0.55);

    // ---------------------------------------------------------------- 아파트 단지
    const aptBaseX = roadCenterX - roadW / 2 - 74; // ~ -207
    addFlatRect(westGroup, 134, 370, aptBaseX, 5, 0.025, 0x0c1526, 0.62);
    addLoop(
      westGroup,
      [
        [aptBaseX - 67, 0.1, -180],
        [aptBaseX + 67, 0.1, -180],
        [aptBaseX + 67, 0.1, 190],
        [aptBaseX - 67, 0.1, 190],
      ],
      0x395880,
      0.32
    );

    // 단지 내 녹지 포켓
    addFlatRect(westGroup, 42, 46, aptBaseX + 2, -18, 0.06, 0x0e2421, 0.48);
    addFlatRect(westGroup, 38, 42, aptBaseX + 4, 86, 0.06, 0x0e2421, 0.48);

    // 고층 아파트 8개 동 (판상형 + 타워형 혼합 배치, 14~22층)
    const towers = [
      // 1열 (대로변 근접 동)
      { x: aptBaseX + 36, z: -135, w: 18, d: 54, floors: 16 },
      { x: aptBaseX + 38, z: -58, w: 22, d: 24, floors: 20 },
      { x: aptBaseX + 38, z: 26, w: 18, d: 52, floors: 18 },
      { x: aptBaseX + 36, z: 126, w: 22, d: 24, floors: 19 },
      // 2열 (서쪽 안쪽 고층 동)
      { x: aptBaseX - 32, z: -120, w: 18, d: 58, floors: 22 },
      { x: aptBaseX - 30, z: -26, w: 18, d: 56, floors: 21 },
      { x: aptBaseX - 32, z: 68, w: 18, d: 54, floors: 19 },
      { x: aptBaseX - 28, z: 148, w: 20, d: 44, floors: 17 },
    ];
    for (const t of towers) {
      addApartmentTower(westGroup, t);
    }

    // 아파트 단지 가로수 & 조경 수목
    for (let tz = -160; tz <= 170; tz += 30) {
      addTree(westGroup, roadCenterX - roadW / 2 - 9, tz, 1.0);
    }
    const aptTrees = [
      [aptBaseX + 4, -30],
      [aptBaseX - 4, -8],
      [aptBaseX + 10, -14],
      [aptBaseX + 2, 78],
      [aptBaseX + 10, 94],
      [aptBaseX - 6, 92],
    ];
    for (const [tx, tz] of aptTrees) {
      addTree(westGroup, tx, tz, 1.05);
    }

    group.add(westGroup);
  }

  disableRaycast(group);

  // DOM 랜드마크 라벨용 앵커 좌표
  const landmarks = [
    {
      label: "운동장",
      sub: "1동 앞",
      pos: new THREE.Vector3(0, 6, maxZ + 78),
      accent: "#f59e0b",
    },
    {
      label: "초등학교",
      sub: "3동 뒤 · 담벼락·운동장",
      pos: new THREE.Vector3(0, 14, minZ - 58),
      accent: "#38bdf8",
    },
    {
      label: "평리중학교",
      sub: "운동장 · 교정",
      pos: new THREE.Vector3(maxX + 86, 18, 8),
      accent: "#818cf8",
    },
    {
      label: "대로",
      sub: "서쪽 왕복 6차선",
      pos: new THREE.Vector3(minX - 38, 6, 36),
      accent: "#94a3b8",
    },
    {
      label: "아파트 단지",
      sub: "서쪽 주거지역",
      pos: new THREE.Vector3(minX - 130, 62, -16),
      accent: "#60a5fa",
    },
  ];

  return { group, landmarks };
}
