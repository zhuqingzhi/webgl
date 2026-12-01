import { Geometry, Mesh, Object3D, PerspectiveCamera, } from "./shaderPlan/S2/D5"
import { createBrdfLUT, createCheckerCanvas, createCubeMapFromEquirect, createDebugCubemap, createEquirectTexture, createIrradianceMap, createNormalMapCanvas, createPlane, createPrefilteredMap, createSkyCubemap, createSphere, createWavePlane, createWhiteCanvas } from "./shaderPlan/S2/utils"
import { MeshBasicMaterial, MeshPhongMaterial, MeshStandardMaterial, type PostEffectType } from "./shaderPlan/S2/Materials"
import { TextureLoader } from "./shaderPlan/S2/Loader";
import { CubeTexture, Texture } from "./shaderPlan/S2/Textures";
import { Renderer } from "./shaderPlan/S2/Renderer";
import { AmbientLight, DirectionalLight, SpotLight } from "./shaderPlan/S2/Light";
import GUI from "three/examples/jsm/libs/lil-gui.module.min.js";
import gsap from "gsap";
import { BloomPass, CubeMapPass, EffectComposer, OutputPass, RenderPass, ShaderPass } from "./shaderPlan/S2/Pass";
import { HDRLoader } from "./shaderPlan/S2/hdrLoader";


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
const planeMat = new MeshPhongMaterial({ procedural: 'none', map: concrete, color: [1, 1, 1], shininess: 32, specular: [0.5, 0.5, 0.5], normalScale: 0.5 })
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
planeMat.normalMap = concreteNormalMap
const plane = new Mesh(planeGeo, planeMat)
plane.position = [0, 0, 0]
plane.scale = [10, 10, 10]

const directionalLight = new DirectionalLight([1, 1, 1], 0.3)
directionalLight.position = [2, 0, 5]
const target = new Object3D()
target.position = [0, 0, 0]
directionalLight.target = target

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
  uHasbrdfLUT: true
}
const sphereParam = createSphere(5, 30, 30)
const sphereGeo = new Geometry(sphereParam)
const sphereMat1 = new MeshStandardMaterial({
  procedural: 'none',
  color: [0.2, 0.2, 0.2],   // 深灰金属
  metallic: 1,
  roughness: 0.06,
})

const cubeMap = new CubeTexture({
  // faces: createDebugCubemap(),
  faces: createSkyCubemap(128),
  size: 128,
})
cubeMap.init(renderer.gl)

const irradianceMap = createIrradianceMap(renderer.gl, cubeMap, 32)
sphereMat1.envMap = cubeMap
sphereMat1.irradianceMap = irradianceMap

const prefilteredMap = createPrefilteredMap(renderer.gl, cubeMap, 128, 8)
sphereMat1.prefilteredMap = prefilteredMap
const brdfLUT = createBrdfLUT(renderer.gl, 512)
sphereMat1.brdfLUT = brdfLUT

gui.add(obj, 'showNormalMap', [true, false]).onChange(val => {
  if (val) {
    sphereMat1.normalMap = concreteNormalMap
  } else {
    sphereMat1.normalMap = undefined
  }
})

gui.add(obj, 'showIrradianceMap', [true, false]).onChange(val => {
  if (val) {
    sphereMat1.irradianceMap = irradianceMap
  } else {
    sphereMat1.irradianceMap = undefined
  }
})

gui.add(obj, "normalScale", 0, 5, 0.01).onChange(val => {
  sphereMat1.normalScale = val
})
// 加一个绕 Z 轴旋转的控制
gui.add(obj, 'rotateZ', -Math.PI, Math.PI, 0.01).onChange(v => {
  plane.rotation[2] = v
})
const lightPos = { x: 2, y: 0, z: 5 }
gui.add(lightPos, 'x', -5, 5, 0.01).onChange(val => {
  directionalLight.position[0] = val
})
gui.add(lightPos, 'y', -5, 5, 0.01).onChange(val => {
  directionalLight.position[1] = val
})
gui.add(lightPos, 'z', -5, 5, 0.01).onChange(val => {
  directionalLight.position[2] = val
})

gui.add(obj, 'envMap', [true, false]).onChange(val => {
  if (val) {
    sphereMat1.envMap = cubeMap
  } else {
    sphereMat1.envMap = undefined
  }
})
gui.add(obj, 'uHasPrefilteredMap', [true, false]).onChange(val => {
  if (val) {
    sphereMat1.prefilteredMap = prefilteredMap
  } else {
    sphereMat1.prefilteredMap = undefined
  }
})
gui.add(obj, 'uHasbrdfLUT', [true, false]).onChange(val => {
  if (val) {
    sphereMat1.brdfLUT = brdfLUT
  } else {
    sphereMat1.brdfLUT = undefined
  }
})


const sphere1 = new Mesh(sphereGeo, sphereMat1)
sphere1.position = [-2, 0, 0]

const hdrLoader = new HDRLoader()


const sphere1Folder = gui.addFolder('sphere1')
sphere1Folder.add(sphereMat1, 'metallic', 0, 1, 0.01)
sphere1Folder.add(sphereMat1, 'roughness', 0, 1, 0.01)


const scene = [directionalLight, sphere1, ambientLight]
const effectComposer = new EffectComposer(renderer)
const renderPass = new RenderPass(scene, camera)
effectComposer.addPass(renderPass)


hdrLoader.load("/golden_gate_hills_2k.hdr", hdr => {
  const ele = hdrLoader.toCanvas(hdr)
  // document.body.appendChild(ele)
  const equirectTex = createEquirectTexture(renderer.gl, hdr)
  const cubeMap = createCubeMapFromEquirect(renderer.gl, equirectTex, hdr.width)
  const cubeMapPass = new CubeMapPass(cubeMap)
  effectComposer.addPass(cubeMapPass)

  const cubeFolder = gui.addFolder("cubemap")
  const cubeObj = {
    exposure: 0.5,
    mipLevel: 0,
    faceIndex: 0,
    uUseLod: false,
    uFlipY: false,
  }
  cubeMapPass.material.uniforms.uExposure = cubeObj.exposure
  cubeMapPass.material.uniforms.uMipLevel = cubeObj.mipLevel
  cubeMapPass.material.uniforms.uFaceIndex = cubeObj.faceIndex
  cubeMapPass.material.uniforms.uUseLod = cubeObj.uUseLod

  cubeFolder.add(cubeObj, 'exposure', 0.1, 10, 0.1).onChange(val => {
    cubeMapPass.material.uniforms.uExposure = val
  })
  cubeFolder.add(cubeObj, 'mipLevel', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).onChange(val => {
    cubeMapPass.material.uniforms.uMipLevel = val

  })
  cubeFolder.add(cubeObj, 'faceIndex', [0, 1, 2, 3, 4, 5]).onChange(val => {
    cubeMapPass.material.uniforms.uFaceIndex = val

  })
  cubeFolder.add(cubeObj, 'uUseLod', [true, false]).onChange(val => {
    cubeMapPass.material.uniforms.uUseLod = val
  })
  cubeFolder.add(cubeObj, 'uFlipY', [true, false]).onChange(val => {
    cubeMapPass.material.uniforms.uFlipY = val
  })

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

const outputPass = new OutputPass()
effectComposer.addPass(outputPass)




function render() {
  // renderer.render(scene, camera)
  effectComposer.render()
  requestAnimationFrame(render)
}
render()
