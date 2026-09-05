const fs = require('fs');
const vm = require('vm');

const utilsCode = fs.readFileSync('src/shared/utils.js', 'utf8');
const context = {};
vm.createContext(context);
vm.runInContext(utilsCode, context);

describe('utils edge cases', () => {
  it('extractImages safely handles non-array media', () => {
    const tweet = { legacy: { entities: { media: {} } } };
    expect(context.extractImages(tweet)).toEqual([]);
  });

  it('extractMediaInfo safely handles non-array media', () => {
    const tweet = { legacy: { entities: { media: "not an array" } } };
    expect(context.extractMediaInfo(tweet)).toEqual([]);
  });

  it('extractTweetText handles non-string full_text', () => {
    const tweet = { legacy: { full_text: 12345 } };
    expect(() => context.extractTweetText(tweet)).not.toThrow();
    expect(context.extractTweetText(tweet)).toBe('12345');
  });

  it('extractTweetResult safely handles deeply nested circular references without stack overflow', () => {
    const obj = {};
    obj.circular = obj;
    expect(() => context.extractTweetResult(obj)).not.toThrow();
  });
});
