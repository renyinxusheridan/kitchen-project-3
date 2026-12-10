const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir:'./test/e2e', workers:1, fullyParallel:false, timeout:30000,
  use:{baseURL:'http://127.0.0.1:3230',viewport:{width:390,height:844},screenshot:'only-on-failure',launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}},
  webServer:{command:'npm run preview:workflow',url:'http://127.0.0.1:3230',reuseExistingServer:false},
  reporter:'list'
});
