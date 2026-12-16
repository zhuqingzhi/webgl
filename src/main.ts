import { Geometry, Mesh, Object3D, } from "./shaderPlan/S2/Object3D"
import { createBloomedEquirect, createBrdfLUT, createCheckerCanvas, createCubeMapFromEquirect, createDebugCubemap, createEquirectTexture, createIrradianceMap, createNormalMapCanvas, createPlane, createPrefilteredMap, createSkyCubemap, createSphere, createWavePlane, createWhiteCanvas } from "./shaderPlan/S2/utils"
import { MeshBasicMaterial, MeshPhongMaterial, MeshStandardMaterial, type PostEffectType } from "./shaderPlan/S2/Materials"
import { TextureLoader } from "./shaderPlan/S2/Loader";
import { CubeTexture, Texture } from "./shaderPlan/S2/Textures";
import { Renderer } from "./shaderPlan/S2/Renderer";
import { AmbientLight, DirectionalLight, SpotLight } from "./shaderPlan/S2/Light";
import GUI from "three/examples/jsm/libs/lil-gui.module.min.js";
import gsap from "gsap";
import { BloomPass, CubeMapPass, EffectComposer, Map2DPass, OutputPass, RenderPass, ShaderPass, SSAOPass } from "./shaderPlan/S2/Pass";
import { HDRLoader } from "./shaderPlan/S2/hdrLoader";
import { vec3 } from "gl-matrix";
import { PerspectiveCamera } from "./shaderPlan/S2/Camera";
import { convolveSH, projectEquirectSH, shBasis } from "./shaderPlan/S9/SH";


const canvas = document.getElementById("canvas")! as HTMLCanvasElement;
canvas.style.width = window.innerWidth + "px"
canvas.style.height = window.innerHeight + "px"
canvas.style.display = 'block'
const { width, height } = canvas.getBoundingClientRect()
const dpr = window.devicePixelRatio
canvas.width = Math.round(dpr * width)
canvas.height = Math.round(dpr * height)

const renderer = new Renderer({
  el: canvas
})
const camera = new PerspectiveCamera(Math.PI / 3, canvas.width / canvas.height, 0.1, 1000)
camera.position = [0, 0, 15]

const textureLoader = new TextureLoader()
const texture = textureLoader.load("./color.jpg")
texture.wrapS = renderer.gl.CLAMP_TO_EDGE
texture.wrapT = renderer.gl.CLAMP_TO_EDGE
// texture.colorSpace = 'linear'
const image = createCheckerCanvas(512, 8)

const checker = new Texture({
  image,
  wrapS: renderer.gl.REPEAT,
  wrapT: renderer.gl.REPEAT,
  minFilter: renderer.gl.LINEAR_MIPMAP_LINEAR,
  colorSpace: "linear",
  format: 'rgba8'
})
checker.ready = true

const mat2 = new MeshPhongMaterial({
  color: [1, 1, 1],
  specular: [1, 1, 1],
  shininess: 32,
  procedural: 'checker',
  // procedural: "wood",
  // procedural: "marble",
  // procedural: "cloud"
  // normalMap: normalTex
})
/* const mat2 = new MeshLambertMaterial({
  color: [1, 0.5, 0],
}) */

const planeParam = createPlane(1, 1, 10, 10)
// const planeParam = createWavePlane(1, 1, 10, 10)
const planeGeo = new Geometry(planeParam)

const whiteCanvas = createWhiteCanvas(512)

const planeMap = new Texture({
  image: whiteCanvas,
  wrapS: renderer.gl.REPEAT,
  wrapT: renderer.gl.REPEAT,
  /* wrapS: renderer.gl.MIRRORED_REPEAT,
  wrapT: renderer.gl.MIRRORED_REPEAT, */
  /* magFilter: renderer.gl.NEAREST,
  minFilter: renderer.gl.NEAREST, */
  minFilter: renderer.gl.LINEAR_MIPMAP_LINEAR,
  // minFilter: renderer.gl.NEAREST,
  colorSpace: "linear",
  format: 'rgba8'
})
planeMap.ready = true


const concrete = textureLoader.load("/concrete2/textures/herringbone_concrete_tile_03_diff_2k.jpg")
concrete.colorSpace = 'srgb'
concrete.wrapS = concrete.wrapT = renderer.gl.REPEAT
const concreteNormalMap = textureLoader.load("/concrete2/textures/herringbone_concrete_tile_03_nor_gl_2k.jpg")
concreteNormalMap.colorSpace = 'linear'
concreteNormalMap.format = 'rgba8'
/* const planeMat = new MeshPhongMaterial({
   procedural: 'none', color: [1, 1, 1], 
   shininess: 32, specular: [0.5, 0.5, 0.5],
    normalScale: 0.5 }) */
const planeMat = new MeshStandardMaterial({
  procedural: 'none',
  color: [0.5, 0.5, 0.5],   // 深灰金属
  metallic: 0,
  roughness: 1,
  envIntensity: 0.1
})
const testNormal = new Texture({
  image: createNormalMapCanvas(256, 5),
  wrapS: renderer.gl.REPEAT,
  wrapT: renderer.gl.REPEAT,
  minFilter: renderer.gl.LINEAR_MIPMAP_LINEAR,
  colorSpace: 'linear',      // 数据贴图，绝对不能用 srgb
  format: 'rgba8'
})
testNormal.ready = true
const glowMat = new MeshBasicMaterial({ color: [5, 4, 3] })
// planeMat.normalMap = concreteNormalMap
const plane = new Mesh(planeGeo, planeMat)
plane.position = [0, 0, -0.5]
plane.scale = [10, 10, 10]

const directionalLight = new DirectionalLight([1, 1, 1], 0.3)
directionalLight.init(renderer.gl)
directionalLight.position = [2, 2, 5]
const target = new Object3D()
target.position = [0, 0, 0]
directionalLight.target = target

const directionalLight2 = new DirectionalLight([1, 1, 1], 0.3)
directionalLight2.init(renderer.gl)
directionalLight2.position = [-2, 2, 5]
directionalLight2.target = target

const ambientLight = new AmbientLight([1, 1, 1,], 0.3)

const gui = new GUI({
  autoPlace: true
})
const obj = {
  showNormalMap: false,
  rotateZ: 0,
  normalScale: 0.5,
  envMap: true,
  showIrradianceMap: true,
  faceIndex: 0,
  uHasPrefilteredMap: true,
  dirLight: true,
  ambientLight: true,
  uHasbrdfLUT: true,
  rotationY: 0,
  envIntensity: 0.1,
  SSAOEnabled: false,
  shEnabled: false
}
const cameraPos = {
  z: 15
}
const planeObj = {
  roughness: 1,
  metalness: 0
}
const planeFolder = gui.addFolder('plane')
planeFolder.add(planeObj, "roughness", 0, 1, 0.01).onChange(val => {
  planeMat.roughness = val
})
planeFolder.add(planeObj, "metalness", 0, 1, 0.01).onChange(val => {
  planeMat.metallic = val
})
const sphereParam = createSphere(0.5, 30, 30)
const sphereGeo = new Geometry(sphereParam)
const sphereMat1 = new MeshStandardMaterial({
  procedural: 'none',
  color: [0.2, 0.2, 0.2],   // 深灰金属
  metallic: 1,
  roughness: 0.06,
  envIntensity: 0.1
})



gui.add(obj, 'showNormalMap', [true, false]).onChange(val => {
  if (val) {
    sphereMat1.normalMap = concreteNormalMap
  } else {
    sphereMat1.normalMap = undefined
  }
})


gui.add(obj, "normalScale", 0, 5, 0.01).onChange(val => {
  sphereMat1.normalScale = val
})
gui.add(obj, "envIntensity", 0, 1, 0.01).onChange(val => {
  sphereMat1.envIntensity = val
  planeMat.envIntensity = val
})
// 加一个绕 Z 轴旋转的控制
gui.add(obj, 'rotateZ', -Math.PI, Math.PI, 0.01).onChange(v => {
  plane.rotation[2] = v
})
const lightPos = { x: 2, y: 2, z: 5 }
const dirLightShadow = directionalLight.shadow
const dirLightFolder = gui.addFolder("平行光")
dirLightFolder.add(lightPos, 'x', -5, 5, 0.01).onChange(val => {
  directionalLight.position[0] = val
})
dirLightFolder.add(lightPos, 'y', -5, 5, 0.01).onChange(val => {
  directionalLight.position[1] = val
})
dirLightFolder.add(lightPos, 'z', -5, 5, 0.01).onChange(val => {
  directionalLight.position[2] = val
})
dirLightFolder.add(dirLightShadow, 'bias', 0, 0.5, 0.01)
dirLightFolder.add(dirLightShadow, 'radius', 0, 5, 0.01)
dirLightFolder.add(dirLightShadow, 'enabled', [true, false])
dirLightFolder.add(dirLightShadow.mapSize, '0', [512, 1024, 2048]).onChange(val => {
  dirLightShadow.mapSize = [val, val]
})



/* const sphere1 = new Mesh(sphereGeo, sphereMat1)
sphere1.position = [0, 0, 0] */

const spherelist = []
for (let i = -3; i <= 3; i++) {
  const sphere = new Mesh(sphereGeo, sphereMat1)
  sphere.position = [i * 1.05, 0, 0]
  spherelist.push(sphere)
}

const hdrLoader = new HDRLoader()


const sphere1Folder = gui.addFolder('sphere1')
sphere1Folder.add(sphereMat1, 'metallic', 0, 1, 0.01)
sphere1Folder.add(sphereMat1, 'roughness', 0, 1, 0.01)



const scene = [directionalLight, ...spherelist, plane, ambientLight]
const effectComposer = new EffectComposer(renderer)
const ssao = new SSAOPass()
effectComposer.addPass(ssao)
const renderPass = new RenderPass(scene, camera)
effectComposer.addPass(renderPass)


hdrLoader.load("/golden_gate_hills_2k.hdr", hdr => {
  const ele = hdrLoader.toCanvas(hdr)
  // document.body.appendChild(ele)
  const equirectTex = createEquirectTexture(renderer.gl, hdr)
  const bloomedTex = createBloomedEquirect(renderer.gl, equirectTex, 1024)
  const envCube = createCubeMapFromEquirect(renderer.gl, bloomedTex, 1024)
  const irradiance = createIrradianceMap(renderer.gl, envCube, 32)
  const prefiltered = createPrefilteredMap(
    renderer.gl, equirectTex, hdr.width, hdr.height, 512, 9   // ← 源改成 equirect
  )
  const brdfLUT = createBrdfLUT(renderer.gl, 512)

  sphereMat1.envMap = envCube
  sphereMat1.irradianceMap = irradiance
  sphereMat1.prefilteredMap = prefiltered
  sphereMat1.brdfLUT = brdfLUT
  planeMat.envMap = envCube
  planeMat.irradianceMap = irradiance
  planeMat.prefilteredMap = prefiltered
  planeMat.brdfLUT = brdfLUT

  const shRadiance = projectEquirectSH(hdr)
  const shIrradiance = convolveSH(shRadiance)
  console.log('SH irradiance:', Array.from(shIrradiance))
  // 传给材质
  sphereMat1.shCoeffs = shIrradiance
  planeMat.shCoeffs = shIrradiance

  gui.add(obj, 'shEnabled', [true, false]).onChange(val => {
    if (val) {
      sphereMat1.shCoeffs = shIrradiance
      planeMat.shCoeffs = shIrradiance
    } else {
      sphereMat1.shCoeffs = undefined
      planeMat.shCoeffs = undefined
    }
  })
  /* const cubemappass = new CubeMapPass(bloomedTex)
  effectComposer.addPass(cubemappass)
  cubemappass.material.uniforms.uUseLod = true
  cubemappass.material.uniforms.uExposure = 0.1
  cubemappass.material.uniforms.uMipLevel = 0
  const cubeObj = {
    mipLevel: 0
  }
  gui.add(cubeObj, 'mipLevel', [0, 1, 2, 3, 4, 5, 6, 7, 8]).onChange(val => {
    cubemappass.material.uniforms.uMipLevel = val
  }) */

  /*  const map2dPass = new Map2DPass(bloomedTex)
   effectComposer.addPass(map2dPass) */
})

gui.add(obj, 'dirLight', [true, false]).onChange(val => {
  if (val) {
    scene.unshift(directionalLight)
  } else {
    scene.shift()
  }
})
gui.add(obj, 'ambientLight', [true, false]).onChange(val => {
  if (val) {
    scene.push(ambientLight)
  } else {
    scene.pop()
  }
})

gui.add(obj, 'rotationY', 0, Math.PI * 2, 0.1).onChange(val => {
  const x = 15 * Math.cos(val)
  const z = 15 * Math.sin(val)
  const pos = vec3.fromValues(x, 0, z)
  camera.position = pos
})
gui.add(cameraPos, 'z', 0.1, 20, 0.1).onChange(val => {
  camera.position[2] = val
})
const ssaoParams = {
  enabled: false,
  radius: 0.5,
  uAOIntensity: 0.7
}
const ssaoFolder = gui.addFolder('ssao')
ssaoFolder.add(ssaoParams, 'enabled', [true, false]).onChange(val => {
  ssao.enabled = val
  sphereMat1.SSAOEnabled = val
  planeMat.SSAOEnabled = val
})
ssaoFolder.add(ssaoParams, 'radius', 0.1, 3).onChange(val => {
  ssao.material.uniforms.uRadius = val
})
ssaoFolder.add(ssaoParams, 'uAOIntensity', 0.1, 3).onChange(val => {
  ssao.material.uniforms.uAOIntensity = val
})



const outputPass = new OutputPass()
effectComposer.addPass(outputPass)


function render() {
  // renderer.render(scene, camera)
  effectComposer.render()
  requestAnimationFrame(render)
}
render()
