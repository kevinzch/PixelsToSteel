import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { POTATO_H_MM, POTATO_W_MM } from '../constants/grinds.js';
import {
  createHinokiBoardMaps,
  createPotatoFleshMaps,
  createPotatoSkinMaps,
  createSteelMaps,
  createKasumiMaps,
  createWalnutWoodMaps,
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
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdfd3c0);
    this.scene.fog = new THREE.Fog(0xd8cbb8, 340, 680);

    // Metallic PBR reflection environment for multi-zone brushed steel blade
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    pmrem.dispose();

    this.mainCamera = new THREE.PerspectiveCamera(21, 1, 10, 1200);
    this.macroCamera = new THREE.OrthographicCamera(-4.5, 4.5, 4.5, -4.5, 10, 400);

    this.camDist = 352;
    this.camTarget = new THREE.Vector3(12, 34, 0);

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

    this.sliceManager = new SliceRibbonManager(this.scene);

    this.width = 800;
    this.height = 600;
    this.dpr = 1;
    this.resize();
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x7d654a, 0.56);
    this.scene.add(hemi);

    // Tight key light casting sharp soft contact shadows on cutting board
    const key = new THREE.DirectionalLight(0xfff0d4, 1.65);
    key.position.set(62, 134, 92);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 25;
    key.shadow.camera.far = 320;
    const d = 68;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    // Warm subsurface backlight illuminating translucent potato slices
    const backWarm = new THREE.DirectionalLight(0xffe6af, 1.05);
    backWarm.position.set(-46, 52, -88);
    this.scene.add(backWarm);

    // Overhead rim light catching blade spine chamfer & mirror micro-bevel
    const topRim = new THREE.DirectionalLight(0xffffff, 0.72);
    topRim.position.set(-15, 145, -35);
    this.scene.add(topRim);

    // Cool side fill separating blade faces cleanly
    const coolFill = new THREE.DirectionalLight(0xe2ecf8, 0.45);
    coolFill.position.set(-95, 46, 70);
    this.scene.add(coolFill);
  }

  _setupBoardAndBackdrop() {
    const boardMaps = createHinokiBoardMaps();
    boardMaps.map.repeat.set(1.3, 1.1);
    boardMaps.bumpMap.repeat.set(1.3, 1.1);

    const boardMat = new THREE.MeshStandardMaterial({
      map: boardMaps.map,
      bumpMap: boardMaps.bumpMap,
      bumpScale: 0.25,
      roughness: 0.68,
      metalness: 0.0
    });

    // Foreground 24mm chamfered thick Hinoki cutting board: top strictly at y = 0, front edge at z = +38mm
    const boardGeom = new RoundedBoxGeometry(360, 24, 126, 4, 2.2);
    const board = new THREE.Mesh(boardGeom, boardMat);
    board.position.set(16, -12, -25);
    board.receiveShadow = true;
    this.scene.add(board);

    // Soft contact AO + wet juice reflection patch beneath potato & cutting zone
    const wetTex = createWetBoardPatchTexture();
    const wetMat = new THREE.MeshPhysicalMaterial({
      map: wetTex,
      transparent: true,
      opacity: 0.65,
      roughness: 0.14,
      clearcoat: 0.75,
      depthWrite: false
    });
    this.wetPatch = new THREE.Mesh(new THREE.PlaneGeometry(54, 48), wetMat);
    this.wetPatch.rotation.x = -Math.PI / 2;
    this.wetPatch.position.set(16, 0.04, 0);
    this.scene.add(this.wetPatch);

    // Darker warm walnut studio workbench counter below cutting board (y = -24)
    const counterMat = new THREE.MeshStandardMaterial({
      color: 0x8f7d69,
      roughness: 0.88,
      metalness: 0.0
    });
    const counter = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1000), counterMat);
    counter.rotation.x = -Math.PI / 2;
    counter.position.set(16, -24.1, -90);
    counter.receiveShadow = true;
    this.scene.add(counter);

    // Warm vignette backdrop wall
    const backdropTex = createStudioBackdropTexture();
    const backdropMat = new THREE.MeshBasicMaterial({ map: backdropTex, fog: false });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(900, 520), backdropMat);
    backdrop.position.set(16, 85, -260);
    this.scene.add(backdrop);
  }

  resize() {
    this.width = Math.max(320, window.innerWidth);
    this.height = Math.max(320, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);

    const aspect = this.width / this.height;
    this.mainCamera.aspect = aspect;

    // Frame foreground chamfered board face (y = 0..-24), D-potato (46mm), and blade choil cleanly
    const halfTan = Math.tan((this.mainCamera.fov * 0.5 * Math.PI) / 180);
    const desiredHeightMm = 132;
    const desiredWidthMm = 114;
    const distH = (desiredHeightMm * 0.5) / halfTan;
    const distW = (desiredWidthMm * 0.5) / (halfTan * aspect);

    this.camDist = Math.max(distH, distW, 352);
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

  updateCameras(wallX, tipYMm) {
    const centerX = wallX + (POTATO_W_MM - wallX) * 0.22;
    const diff = centerX - this.camTarget.x;
    let cameraMoving = false;
    if (Math.abs(diff) > 0.02) {
      this.camTarget.x += diff * 0.16;
      cameraMoving = true;
    } else {
      this.camTarget.x = centerX;
    }

    this.wetPatch.position.x = wallX + 14;
    this.mainCamera.position.set(this.camTarget.x, 42, this.camDist);
    this.mainCamera.lookAt(this.camTarget.x, 33, 0);

    const focusY = Math.max(3.6, Math.min(POTATO_H_MM + 5.8, tipYMm + 0.8));
    const focusX = wallX + 1.05;
    const halfSpan = 3.2;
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
      this.renderer.setViewport(0, this.height - lCss, lCss, lCss);
      this.renderer.setScissor(0, this.height - lCss, lCss, lCss);
      this.renderer.render(this.scene, this.macroCamera);

      this.loupeCtx.clearRect(0, 0, lPx, lPx);
      this.loupeCtx.drawImage(this.mainCanvas, 0, 0, lPx, lPx, 0, 0, lPx, lPx);
    }

    this.renderer.setViewport(0, 0, this.width, this.height);
    this.renderer.setScissor(0, 0, this.width, this.height);
    this.renderer.render(this.scene, this.mainCamera);

    this.renderer.setScissorTest(false);
  }
}
