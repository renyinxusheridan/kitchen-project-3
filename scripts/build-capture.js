const { build } = require('esbuild');
const { mkdirSync, copyFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
(async () => {
  mkdirSync('public/vendor',{recursive:true});
  await build({ stdin: { contents: "export { BarcodeDetector, setZXingModuleOverrides } from 'barcode-detector/ponyfill';", resolveDir:process.cwd() }, bundle:true, format:'esm', platform:'browser', minify:true, outfile:'public/vendor/barcode.js' });
  const root = path.resolve(path.dirname(require.resolve('zxing-wasm/reader')),'../../..');
  copyFileSync(path.join(root,'dist/reader/zxing_reader.wasm'),'public/vendor/zxing_reader.wasm');
  copyFileSync(path.join(root,'LICENSE'),'public/vendor/ZXING-WASM-LICENSE.txt');
  copyFileSync('node_modules/barcode-detector/LICENSE','public/vendor/BARCODE-DETECTOR-LICENSE.txt');
  writeFileSync('public/vendor/NOTICE.txt','Barcode decoder: barcode-detector (MIT), zxing-wasm (MIT), ZXing-C++ (Apache-2.0).\nhttps://github.com/Sec-ant/barcode-detector\nhttps://github.com/Sec-ant/zxing-wasm\nhttps://github.com/zxing-cpp/zxing-cpp\n');
  console.log('Barcode decoder and WASM built locally.');
})().catch(() => { console.error('Could not build the barcode decoder. Run npm ci, then npm run build.'); process.exitCode=1; });
