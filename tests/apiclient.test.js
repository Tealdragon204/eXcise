const fs = require('fs');
const vm = require('vm');

const utilsCode = fs.readFileSync('src/shared/utils.js', 'utf8');
const apiClientCode = fs.readFileSync('src/background/apiClient.js', 'utf8');
const context = {};
vm.createContext(context);
vm.runInContext(utilsCode, context);
vm.runInContext(apiClientCode, context);

describe('apiClient edge cases', () => {
  it('extractMp4 handles non-array variants properly', () => {
    const data = { video_info: { variants: "not an array" }, type: 'video' };
    expect(() => context.extractMp4(data)).not.toThrow();
  });
});
