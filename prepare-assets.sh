#!/usr/bin/env bash
# Exact published dependencies. Run after npm ci. No API keys, no custom model.
set -euo pipefail
mkdir -p public/vendor public/ort public/models/mobilenet-v2
fetch(){
  local url="$1" file="$2"
  curl --fail --location --silent --show-error --retry 2 --max-time 120 "$url" -o "$file"
}
fetch 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js' public/vendor/tf.min.js
fetch 'https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js' public/vendor/mobilenet.min.js
fetch 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js' public/vendor/jszip.min.js
for file in model.json group1-shard1of4 group1-shard2of4 group1-shard3of4 group1-shard4of4; do
  fetch "https://storage.googleapis.com/tfjs-models/savedmodel/mobilenet_v2_1.0_224/$file" "public/models/mobilenet-v2/$file"
done
for file in ort-wasm-simd-threaded.jsep.mjs ort-wasm-simd-threaded.jsep.wasm ort-wasm-simd-threaded.mjs ort-wasm-simd-threaded.wasm; do
  cp "node_modules/onnxruntime-web/dist/$file" "public/ort/$file"
done
sha256sum --check expected-assets.sha256
