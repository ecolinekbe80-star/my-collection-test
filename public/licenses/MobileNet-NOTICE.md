# MobileNet V2 local model and browser runtime

- TensorFlow.js 4.22.0 (Apache-2.0), official minified browser bundle vendored as vendor/tf.min.js; TensorFlow.js Authors copyright notices retained in file.
- @tensorflow-models/mobilenet 2.1.1 (Apache-2.0), official browser bundle vendor/mobilenet.min.js. Google/TensorFlow.js Authors copyright notices retained.
- Pretrained MobileNet V2 alpha 1.0, 224x224 graph and four weight shards from the already downloaded official TensorFlow.js Google model: https://storage.googleapis.com/tfjs-models/savedmodel/mobilenet_v2_1.0_224/ . The standard model loader and published ImageNet model are used; no model training, no modifications to weights or graph.

License: Apache-2.0.txt in this directory. Asset hashes in mobilenet-asset-sha256.txt.
