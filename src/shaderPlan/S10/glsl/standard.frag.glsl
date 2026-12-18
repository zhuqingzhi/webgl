precision highp float;
#include ./lib/common.glsl
out vec4 fragColor;
uniform vec3 uLightColor[MAX_LIGHTS];
uniform vec3 uLightPosition[MAX_LIGHTS];
uniform float uLightIntensity[MAX_LIGHTS];
uniform int uLightCount;
uniform vec3 uDirectLightColor[MAX_LIGHTS];
uniform vec3 uDirectLightDirection[MAX_LIGHTS];
uniform float uDirectLightIntensity[MAX_LIGHTS];
uniform int uDirLightCount;
in vec2 vUv;
in vec3 vTangent;

uniform sampler2D uTexture;
uniform bool uHasMap;
#ifdef HAS_NORMAL_MAP
uniform sampler2D uNormalMap;
uniform bool uHasNormalMap;
uniform float uNormalScale;
#endif

in vec3 vNormal;
in vec4 vWorldPos;
uniform vec3 uAmbientColor;

uniform vec3 uCameraPos;
uniform int uProcedural;

        // PBR都有
uniform float uRoughness;
uniform float uMetallic;

struct Material {
  vec3 color;
};
uniform Material uMaterial;
uniform float uTime;

uniform samplerCube uEnvMap;
uniform float uEnvIntensity;
uniform bool uHasEnvMap;

#ifdef HAS_IRRADIANCE_MAP
uniform samplerCube uIrradianceMap;
#endif
uniform samplerCube uPrefilteredMap;
uniform bool uHasPrefilteredMap;
uniform sampler2D uBrdfLUT;
uniform bool uHasBrdfLUT;

#ifdef USE_SSAO
uniform samplerCube uSSAOMap;
#endif

uniform vec2 uResolution;

        // 阴影部分
struct Shadow {
  bool enabled;
  float bias;
  vec2 mapSize;
  float radius;
  mat4 lightMVP;
};
uniform sampler2D uDirectionalLightShadowMap[NUM_DIR_LIGHT_SHADOWS];
uniform Shadow uDirectionalLightShadow[NUM_DIR_LIGHT_SHADOWS];

#ifdef HAS_SH
uniform vec3 uSH[9];
#endif
// pcf
float sampleShadowDepth(int lightIndex, vec2 uv) {
  if(lightIndex == 0) {
    return texture(uDirectionalLightShadowMap[0], uv).r;
  }
  if(lightIndex == 1) {
    return texture(uDirectionalLightShadowMap[1], uv).r;
  }
}
float shadowPCF(int lightIndex) {
  Shadow shadow = uDirectionalLightShadow[lightIndex];
  vec2 texel = 1. / shadow.mapSize;
  vec4 lightClipPos = shadow.lightMVP * vWorldPos;
  vec3 ndc = lightClipPos.xyz / lightClipPos.w;
  if(ndc.x > 1. || ndc.x < -1. || ndc.y > 1. || ndc.y < -1. || ndc.z > 1. || ndc.z < -1.)
    return 1.;
  vec3 proj = ndc * 0.5 + 0.5;
  float lit = 0.;
  for(int i = -1; i <= 1; i++) {
    for(int j = -1; j <= 1; j++) {
      vec2 uv = proj.xy + vec2(float(i), float(j)) * texel * shadow.radius;
      float depth = sampleShadowDepth(lightIndex, uv);
      lit += (proj.z - shadow.bias) < depth ? 1. : 0.;
    }
  }
  return lit / 9.;
}       

        // ---- BRDF 三项 ----
float distributionGGX(vec3 N, vec3 H, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / (PI * denom * denom);
}

float geometrySchlickGGX(float NdotV, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / (NdotV * (1.0 - k) + k);
}

float geometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
  float NdotV = max(dot(N, V), 0.0);
  float NdotL = max(dot(N, L), 0.0);
  return geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
float checker(vec2 uv, float n) {
  vec2 p = uv * n;
  vec2 w = fwidth(p);                       // 屏幕空间导数，一个像素跨多少格子
  vec2 i = 2.0 * (abs(fract((p - 0.5 * w) * 0.5) - 0.5) - abs(fract((p + 0.5 * w) * 0.5) - 0.5)) / w;
  return 0.5 - 0.5 * i.x * i.y;
}
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);              // 格子索引
  vec2 f = fract(p);              // 格内坐标 0~1
  f = f * f * (3.0 - 2.0 * f);    // smoothstep，让插值在边界处平滑

  float a = hash(i);                          // 左下
  float b = hash(i + vec2(1.0, 0.0));         // 右下
  float c = hash(i + vec2(0.0, 1.0));         // 左上
  float d = hash(i + vec2(1.0, 1.0));         // 右上

  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for(int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.0;       // 频率翻倍
    a *= 0.5;       // 振幅减半
  }
  return v;
}
vec3 wood(vec2 uv) {
  vec2 q = uv * vec2(2.0, 1.0);
  float grain = fbm(q * 4.0);                      // 木纹扰动
  float rings = sin((q.x * 8.0 + grain * 3.0) * 3.14159);
  return mix(vec3(0.35, 0.18, 0.08), vec3(0.70, 0.45, 0.25), rings * 0.5 + 0.5);
}
vec3 marble(vec2 uv) {
  float m = fbm(uv * 3.0);
  float veins = abs(sin(uv.x * 6.0 + m * 8.0));
  return mix(vec3(0.05), vec3(0.95), pow(veins, 0.3));
}
vec3 cloud(vec2 uv) {
  float c = fbm(uv * 8.0 + uTime * 0.001);
  return mix(vec3(0.30, 0.50, 0.80), vec3(1.0), smoothstep(0.5, 0.9, c));
}
vec3 computeAlbedo() {
  if(uProcedural == 0) {
    return uMaterial.color *
      (uHasMap ? texture(uTexture, vUv).rgb : vec3(1.0));
  }
  if(uProcedural == 1)
    return vec3(checker(vUv, 8.0));
  if(uProcedural == 2)
    return wood(vUv);
  if(uProcedural == 3)
    return marble(vUv);
  if(uProcedural == 4)
    return cloud(vUv);
  return uMaterial.color;
}

#ifdef HAS_IRRADIANCE_MAP
vec3 shIrradiance(vec3 n) {
  vec3 r = uSH[0] * 0.282095;
  r += uSH[1] * 0.488603 * n.y;
  r += uSH[2] * 0.488603 * n.z;
  r += uSH[3] * 0.488603 * n.x;
  r += uSH[4] * 1.092548 * n.x * n.y;
  r += uSH[5] * 1.092548 * n.y * n.z;
  r += uSH[6] * 0.315392 * (3.0 * n.z * n.z - 1.0);
  r += uSH[7] * 1.092548 * n.x * n.z;
  r += uSH[8] * 0.546274 * (n.x * n.x - n.y * n.y);
  return max(r, 0.0);
}
#endif
void main() {
  vec3 N = normalize(vNormal);

  #ifdef HAS_NORMAL_MAP
  vec3 T = normalize(vTangent);
  vec3 B = normalize(cross(N, T));
  mat3 TBN = mat3(T, B, N);
  vec3 n = texture(uNormalMap, vUv).xyz * 2. - 1.;
  n.xy *= uNormalScale;
  N = normalize(TBN * n);
  #endif

  vec3 V = normalize(uCameraPos - vWorldPos.xyz);
  vec3 albedo = computeAlbedo();
  float roughness = clamp(uRoughness, 0.001, 1.0);   // ← 坑：clamp 到 0.04
  float metallic = uMetallic;

  // F0：绝缘体 0.04，金属用 albedo
  vec3 F0 = mix(vec3(0.04), albedo, metallic);
  vec3 Lo = vec3(0.0);
  for(int i = 0; i < MAX_LIGHTS; i++) {
    if(i >= uDirLightCount)
      break;
    vec3 L = normalize(uDirectLightDirection[i]);
    vec3 H = normalize(L + V);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.0);
    if(NdotL <= 0.0)
      continue;

    float D = distributionGGX(N, H, roughness);
    float G = geometrySmith(N, V, L, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);

    vec3 numerator = D * G * F;
    float denominator = 4.0 * NdotL * NdotV + 0.0001;
    vec3 specular = numerator / denominator;

                // 能量守恒：漫反射只拿没被反射的部分
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    vec3 diffuse = kD * albedo / PI;

    vec3 radiance = uDirectLightColor[i] * uDirectLightIntensity[i];

    float shadow = shadowPCF(i);
    Lo += (diffuse + specular) * radiance * NdotL * shadow;
  }

  float NdotV_amb = max(dot(N, V), 0.0);
  vec3 F_amb = fresnelSchlick(NdotV_amb, F0);      // ← 用 NdotV，不是 NdotH
  vec3 kD_amb = (vec3(1.0) - F_amb) * (1.0 - metallic);

  vec3 ambient = vec3(0);
  vec3 diffuseEnv = vec3(0);

  vec3 irradiance;
  #if defined(HAS_SH)
  irradiance = shIrradiance(N);
  irradiance = uSH[0] * 0.282095;   // 只保留平均项，临时
  diffuseEnv = kD_amb * albedo * irradiance * uEnvIntensity;
  #elif defined(HAS_IRRADIANCE_MAP)
  irradiance = texture(uIrradianceMap, N).rgb;
  diffuseEnv = kD_amb * albedo * irradiance * uEnvIntensity;
  #else
  diffuseEnv = kD_amb * albedo * uAmbientColor;
  #endif

  #ifdef USE_SSAO
  float ao = texture(uSSAOMap, gl_FragCoord.xy / uResolution).r;
  diffuseEnv *= ao;
  #endif

  if(uHasPrefilteredMap) {
    vec3 R = reflect(-V, N);
    float maxMip = log2(float(textureSize(uPrefilteredMap, 0).x));
    vec3 prefiltered = textureLod(uPrefilteredMap, R, roughness * (maxMip - 1.)).rgb;

    vec3 specularEnv;
    if(uHasBrdfLUT) {
      vec2 AB = texture(uBrdfLUT, vec2(NdotV_amb, roughness)).rg;
      specularEnv = prefiltered * (F0 * AB.x + AB.y);
                    // fragColor = vec4(AB, 0.0, 1.0);
                    // return;
    } else {
      specularEnv = prefiltered * (F0 * 0.9 + 0.1);   // 旧近似，留作降级对比
    }
    ambient += specularEnv;
  } else if(uHasEnvMap) {
    vec3 R = reflect(-V, N);
                // 镜面：用R方向采样
    vec3 prefiltered = texture(uEnvMap, R).rgb;
    vec3 specularEnv = prefiltered * (F0 * 0.9 + 0.1);
    ambient += specularEnv;
  }

  fragColor = vec4(ambient + Lo, 1.0);

}