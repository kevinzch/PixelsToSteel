import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { POTATO_H_MM, POTATO_W_MM } from '../constants/grinds.js';
import {
  createHinokiBoardMaps,
  createPotatoFleshMaps,
  createPotatoSkinMaps,
  createSteelMaps,
  createKasumiMaps,
  createWalnutWoodMaps,
  createContactShadowTexture,
  createWetBoardPatchTexture,
  createStudioBackdropTexture
} from './ProceduralTextures.js';
import { PotatoMesh } from './PotatoMesh.js';
import { KnifeMesh } from './KnifeMesh.js';
import { SliceRibbonManager } from './SliceRibbonMesh.js';

export class StudioScene {
  constructor(mainCanvas, loupeCanvas, loupeContainer) {
    this.mainCanvas = mainCanvas;
    this.loupeCanvas = loupeCanvas;
    this.loupeCtx = loupeCanvas.getContext('2d');
    this.loupeContainer = loupeContainer;

    this.renderer = new THREE.WebGLRenderer({
      canvas: mainCanvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdfd3c0);
    this.scene.fog = new THREE.Fog(0xd8cbb8, 340, 680);

    // True HDR 3D Studio Softbox Scene baked into PMREM for high-contrast brushed silver steel
    this.envTarget = this._bakeHdrStudioEnvironment();
    this.scene.environment = this.envTarget.texture;

    this.mainCamera = new THREE.PerspectiveCamera(25, 1, 10, 1200);
    this.macroCamera = new THREE.OrthographicCamera(-4.5, 4.5, 4.5, -4.5, 10, 400);

    this.camDist = 336;
    this.camTarget = new THREE.Vector3(11.2, 33, 0);

    this._setupLights();
    this._setupBoardAndBackdrop();

    const fleshMaps = createPotatoFleshMaps();
    const skinMaps = createPotatoSkinMaps();
    const steelMaps = createSteelMaps();
    const kasumiMaps = createKasumiMaps();
    const walnutMaps = createWalnutWoodMaps();

    this.potatoMesh = new PotatoMesh(fleshMaps, skinMaps);
    this.scene.add(this.potatoMesh.group);

    this.knifeMesh = new KnifeMesh(steelMaps, kasumiMaps, walnutMaps);
    this.scene.add(this.knifeMesh.group);

    this.sliceManager = new SliceRibbonManager(this.scene, fleshMaps);

    this.width = 800;
    this.height = 600;
    this.dpr = 1;
    this.resize();
  }

  _bakeHdrStudioEnvironment() {
    const envScene = new THREE.Scene();
    const disposables = [];

    const addBoxPanel = (geom, mat, px, py, pz, rx = 0, ry = 0) => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, 0);
      envScene.add(m);
      disposables.push(geom, mat);
    };

    // Satin gunmetal room interior (prevents black metal dropouts)
    addBoxPanel(
      new THREE.BoxGeometry(120, 80, 120),
      new THREE.MeshBasicMaterial({ color: 0x383e4a, side: THREE.BackSide }),
      0, 0, 0
    );
    // Front-Right Choil Softbox (HDR luminance 2.6)
    addBoxPanel(
      new THREE.PlaneGeometry(46, 42),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfffdf8).multiplyScalar(2.6) }),
      10, 8, 52, 0, Math.PI
    );
    // Cool Left-Front Rim Strip (HDR luminance 2.2) leaving dark negative-fill gap near x=-8
    addBoxPanel(
      new THREE.PlaneGeometry(18, 38),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6f0ff).multiplyScalar(2.2) }),
      -24, 10, 48, 0, Math.PI
    );
    // Overhead Key Softbox (HDR luminance 3.0)
    addBoxPanel(
      new THREE.PlaneGeometry(70, 50),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(3.0) }),
      0, 38, 6, Math.PI / 2, 0
    );
    // Right & Left Side Bevel Softboxes
    addBoxPanel(
      new THREE.PlaneGeometry(58, 36),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff7eb).multiplyScalar(2.5) }),
      55, 12, 5, 0, -Math.PI / 2
    );
    addBoxPanel(
      new THREE.PlaneGeometry(58, 36),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe6f0ff).multiplyScalar(2.2) }),
      -55, 12, 5, 0, Math.PI / 2
    );
    // Warm Timber Floor Bounce
    addBoxPanel(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9e6834).multiplyScalar(1.1) }),
      0, -38, 0, -Math.PI / 2, 0
    );

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const target = pmrem.fromScene(envScene, 0.03);
    pmrem.dispose();
    for (const d of disposables) d.dispose();
    return target;
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x705840, 0.54);
    this.scene.add(hemi);

    // Tight key light casting sharp soft contact shadows on cutting board
    const key = new THREE.DirectionalLight(0xfff0d4, 1.75);
    key.position.set(58, 128, 86);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 25;
    key.shadow.camera.far = 320;
    const d = 75;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0004;
    this.scene.add(key);

    // Gentle front choil fill light illuminating brushed steel in main view & macro loupe
    const frontFill = new THREE.DirectionalLight(0xfffcf5, 0.72);
    frontFill.position.set(18, 28, 145);
    this.scene.add(frontFill);

    // Warm subsurface backlight illuminating translucent potato slices
    const backWarm = new THREE.DirectionalLight(0xffe6af, 1.05);
    backWarm.position.set(-46, 52, -88);
    this.scene.add(backWarm);

    // Overhead rim light catching blade spine chamfer & mirror micro-bevel
    const topRim = new THREE.DirectionalLight(0xffffff, 0.78);
    topRim.position.set(-14, 145, -28);
    this.scene.add(topRim);

    // Cool side fill separating blade faces cleanly
    const coolFill = new THREE.DirectionalLight(0xdce8f8, 0.46);
    coolFill.position.set(-95, 46, 70);
    this.scene.add(coolFill);
  }

  _setupBoardAndBackdrop() {
    const boardMaps = createHinokiBoardMaps();
    boardMaps.map.repeat.set(1.3, 1.1);
    boardMaps.normalMap.repeat.set(1.3, 1.1);

    const boardMat = new THREE.MeshPhysicalMaterial({
      map: boardMaps.map,
      normalMap: boardMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.50,
      metalness: 0.0,
      clearcoat: 0.16,
      clearcoatRoughness: 0.35,
      envMapIntensity: 0.65
    });

    // Foreground 22mm chamfered thick seasoned cutting board: top strictly at y = 0, front bevel at z = +33mm
    const boardGeom = new RoundedBoxGeometry(360, 22, 110, 5, 2.4);
    const board = new THREE.Mesh(boardGeom, boardMat);
    board.position.set(16, -11, -22);
    board.castShadow = true;
    board.receiveShadow = true;
    this.scene.add(board);

    // Soft dark elliptical ambient-occlusion contact shadow directly grounding the potato
    const contactTex = createContactShadowTexture();
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(66, 62), contactMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(20, 0.03, -7);
    this.scene.add(this.contactShadow);

    // Glossy wet juice reflection patch beneath active cut zone
    const wetTex = createWetBoardPatchTexture();
    const wetMat = new THREE.MeshPhysicalMaterial({
      map: wetTex,
      transparent: true,
      opacity: 0.58,
      roughness: 0.10,
      clearcoat: 0.85,
      depthWrite: false
    });
    this.wetPatch = new THREE.Mesh(new THREE.PlaneGeometry(42, 40), wetMat);
    this.wetPatch.rotation.x = -Math.PI / 2;
    this.wetPatch.position.set(10, 0.05, 4);
    this.scene.add(this.wetPatch);

    // Darker warm walnut studio workbench counter below cutting board (y = -22.1)
    const counterMat = new THREE.MeshStandardMaterial({
      color: 0x584636,
      roughness: 0.88,
      metalness: 0.0
    });
    const counter = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1000), counterMat);
    counter.rotation.x = -Math.PI / 2;
    counter.position.set(16, -22.1, -90);
    counter.receiveShadow = true;
    this.scene.add(counter);

    // Warm vignette backdrop wall
    const backdropTex = createStudioBackdropTexture();
    const backdropMat = new THREE.MeshBasicMaterial({ map: backdropTex, fog: false });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(900, 520), backdropMat);
    backdrop.position.set(16, 85, -260);
    this.scene.add(backdrop);

    // Subtle virtual-coupling force lag indicator (shows tactile hand pull when blade resists in potato)
    this.handGuideGroup = new THREE.Group();
    const guideLineGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 21.6),
      new THREE.Vector3(0, 0, 21.6)
    ]);
    this.handLineMat = new THREE.LineBasicMaterial({
      color: 0x2c5282,
      transparent: true,
      opacity: 0.0
    });
    this.handGuideLine = new THREE.Line(guideLineGeom, this.handLineMat);
    this.handGuideGroup.add(this.handGuideLine);

    const dotGeom = new THREE.RingGeometry(0.42, 0.72, 20);
    this.handDotMat = new THREE.MeshBasicMaterial({
      color: 0x2c5282,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthTest: false
    });
    this.handGuideDot = new THREE.Mesh(dotGeom, this.handDotMat);
    this.handGuideDot.position.z = 21.7;
    this.handGuideGroup.add(this.handGuideDot);
    this.handGuideGroup.visible = false;
    this.scene.add(this.handGuideGroup);
  }

  updateHandGuide(tipX, tipY, handX, handY, showResistance) {
    const clampedHandY = Math.max(0.2, handY);
    const lag = Math.hypot(handX - tipX, clampedHandY - tipY);
    if (!showResistance || lag < 0.85) {
      this.handGuideGroup.visible = false;
      return;
    }
    this.handGuideGroup.visible = true;
    const alpha = Math.min(0.62, (lag - 0.85) * 0.14);
    this.handLineMat.opacity = alpha * 0.85;
    this.handDotMat.opacity = alpha;

    const posAttr = this.handGuideLine.geometry.attributes.position;
    posAttr.setXYZ(0, tipX, tipY, 21.6);
    posAttr.setXYZ(1, handX, clampedHandY, 21.6);
    posAttr.needsUpdate = true;
    this.handGuideDot.position.set(handX, clampedHandY, 21.7);
  }

  resize() {
    this.width = Math.max(320, window.innerWidth);
    this.height = Math.max(320, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);

    const aspect = this.width / this.height;
    this.mainCamera.aspect = aspect;

    // Frame foreground chamfered board edge, plump D-potato, blade choil, and Wa-handle cleanly below top HUD
    const halfTan = Math.tan((this.mainCamera.fov * 0.5 * Math.PI) / 180);
    const desiredHeightMm = 148;
    const desiredWidthMm = 116;
    const distH = (desiredHeightMm * 0.5) / halfTan;
    const distW = (desiredWidthMm * 0.5) / (halfTan * aspect);

    this.camDist = Math.max(distH, distW, 332);
    this.mainCamera.updateProjectionMatrix();

    const rect = this.loupeContainer.getBoundingClientRect();
    const lSize = Math.max(96, Math.round(rect.width || 168));
    this.loupeSizeCss = lSize;
    this.loupeCanvas.width = Math.round(lSize * this.dpr);
    this.loupeCanvas.height = Math.round(lSize * this.dpr);
  }

  screenDeltaToMm(dxPx, dyPx) {
    const halfTan = Math.tan((this.mainCamera.fov * 0.5 * Math.PI) / 180);
    const mmPerPx = (2 * this.camDist * halfTan) / this.height;
    return {
      dxMm: dxPx * mmPerPx * 0.62,
      dyMm: -dyPx * mmPerPx
    };
  }

  updateCameras(wallX, tipYMm, localWall = wallX) {
    const centerX = wallX + (POTATO_W_MM - wallX) * 0.20;
    const diff = centerX - this.camTarget.x;
    let cameraMoving = false;
    if (Math.abs(diff) > 0.02) {
      this.camTarget.x += diff * 0.16;
      cameraMoving = true;
    } else {
      this.camTarget.x = centerX;
    }

    // Grounded contact shadow tracks strictly the immobile world potato [wallX .. POTATO_W_MM]
    this.contactShadow.position.x = 0.5 * (wallX + POTATO_W_MM) - 3.5;
    this.contactShadow.scale.x = Math.max(0.45, (POTATO_W_MM - wallX) / POTATO_W_MM);
    this.wetPatch.position.x = wallX + 10;

    // Low tabletop choil-shot perspective with slight right offset showing 3D russet flank & handle
    this.mainCamera.position.set(this.camTarget.x + 9.5, 25.0, this.camDist);
    this.mainCamera.lookAt(this.camTarget.x + 1.5, 32.5, 0);

    // Keep the crown and the hovering tip inside the circular loupe.
    // Above the normal starting height, zoom out only as far as needed.
    const lift = Math.max(0, tipYMm - POTATO_H_MM);
    const halfSpan = 4 + Math.max(0, lift - 1.2) * 0.65;
    const focusY = Math.max(3.6, Math.min(POTATO_H_MM, tipYMm) + 0.8 + 0.17 * lift);
    const focusX = localWall + 2;
    this.macroCamera.left = -halfSpan;
    this.macroCamera.right = halfSpan;
    this.macroCamera.top = halfSpan;
    this.macroCamera.bottom = -halfSpan;
    this.macroCamera.updateProjectionMatrix();
    this.macroCamera.position.set(focusX, focusY, 120);
    this.macroCamera.lookAt(focusX, focusY, 0);

    return cameraMoving;
  }

  renderFrame() {
    const lCss = this.loupeSizeCss || 168;
    const lPx = Math.round(lCss * this.dpr);
    const wPx = Math.round(this.width * this.dpr);
    const hPx = Math.round(this.height * this.dpr);

    this.renderer.setScissorTest(true);

    if (lCss > 0 && lPx <= wPx && lPx <= hPx) {
      const prevGuide = this.handGuideGroup.visible;
      this.handGuideGroup.visible = false;

      this.renderer.setViewport(0, this.height - lCss, lCss, lCss);
      this.renderer.setScissor(0, this.height - lCss, lCss, lCss);
      this.renderer.render(this.scene, this.macroCamera);

      this.loupeCtx.clearRect(0, 0, lPx, lPx);
      this.loupeCtx.drawImage(this.mainCanvas, 0, 0, lPx, lPx, 0, 0, lPx, lPx);
      this.handGuideGroup.visible = prevGuide;
    }

    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.setScissor(0, 0, this.width, this.height);
    this.renderer.render(this.scene, this.mainCamera);

    this.renderer.setScissorTest(false);
  }
}
