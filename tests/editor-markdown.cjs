const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require(process.env.ZEN_PLAYWRIGHT_PATH || 'playwright');

const body = [
  '- 收到后**再刷新就找不到了！ **体验很差。 专题',
  '- **粗体 *嵌套***，*斜体*，~~删除~~，`**代码**`，[链接][目标]，\\*转义，&amp;，一个未闭合的 **',
  '> ## 引用标题 ##',
  '',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| a | b |',
  '',
  '```md',
  '**围栏里的星号**',
  '```',
  '',
  '![下方图片](zen-image:fixture.png)',
  '',
  '这是**第一段！**接着**第二段。**之后',
  '',
  '[目标]: https://example.com'
].join('\n');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.ZEN_CHROME,
    headless: true
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 950 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.ZEN_TEST_PAGE || pathToFileURL(path.resolve(__dirname, '../Zen抽屉.html')).href + '?standalone');
    await page.evaluate(body => {
      window.imageReads = 0;
      ZenRecordEditor.open({
        kind: '测试', key: 'markdown-test', value: { title: 'Markdown 回归', body },
        readFile: async () => {
          imageReads++;
          return new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='), c => c.charCodeAt(0))], { type: 'image/png' });
        },
        save() {}
      });
    }, body);
    const editor = '#zen-record-dialog .CodeMirror';
    const row = i => page.locator(editor + ' .CodeMirror-line').nth(i);
    const move = async (line, ch) => {
      await page.locator(editor).evaluate((node, pos) => {
        node.CodeMirror.focus();
        node.CodeMirror.setCursor(pos);
      }, { line, ch });
    };
    await page.waitForFunction(() => !!document.querySelector('.zen-rendered-block img')?.naturalWidth);
    assert.equal(await row(0).innerText(), '• 收到后再刷新就找不到了！ 体验很差。 专题');
    assert.equal((await row(0).locator('.zen-md-strong').innerText()).trim(), '再刷新就找不到了！');

    await row(0).locator('.zen-md-strong').click();
    await page.waitForFunction(() => document.querySelector('.CodeMirror-line').textContent.includes('**再刷新就找不到了！ **'));
    assert.equal((await row(0).locator('.zen-md-strong').innerText()).trim(), '再刷新就找不到了！');
    await move(0, body.split('\n')[0].indexOf('体验'));
    await page.waitForFunction(() => !document.querySelector('.CodeMirror-line').textContent.includes('**'));
    assert.equal(await row(0).locator('.zen-md-strong').evaluate(node => getComputedStyle(node).fontWeight), '700');

    assert.equal(await row(1).innerText(), '• 粗体 嵌套，斜体，删除，**代码**，链接，*转义，&，一个未闭合的 **');
    assert.equal(await row(1).locator('.zen-md-strong.zen-md-em').innerText(), '嵌套');
    assert.equal(await row(1).locator('.zen-md-del').innerText(), '删除');
    assert.equal(await row(1).locator('.zen-md-code').innerText(), '**代码**');
    assert.equal(await row(1).locator('.zen-md-link').innerText(), '链接');
    assert.equal(await row(2).locator('.zen-md-h2').innerText(), '引用标题');
    const adjacent = page.locator(editor + ' .CodeMirror-line').filter({ hasText: '接着' });
    assert.equal(await adjacent.innerText(), '这是第一段！接着第二段。之后');
    assert.deepEqual(await adjacent.locator('.zen-md-strong').allTextContents(), ['第一段！', '第二段。']);
    assert.equal(await page.locator('.zen-rendered-block table').count(), 1);
    assert.equal((await page.locator('.zen-rendered-block pre').innerText()).trim(), '**围栏里的星号**');
    await move(1, body.split('\n')[1].indexOf('删除') + 1);
    await page.waitForFunction(() => document.querySelectorAll('.CodeMirror-line')[1].textContent.includes('~~删除~~'));
    assert.doesNotMatch(await row(1).innerText(), /\*斜体\*|\[链接\]/);

    await page.evaluate(() => { window.originalImage = document.querySelector('.zen-rendered-block img'); });
    await move(0, 4);
    await page.keyboard.insertText('新文字');
    await page.waitForFunction(() => document.querySelector('.CodeMirror-line').textContent.includes('新文字'));
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.querySelector('.zen-rendered-block img') === originalImage), true,
      '编辑上方文字必须保留下方图片的原节点');
    assert.equal(await page.evaluate(() => imageReads), 1);

    await page.locator('[data-record-mode=source]').click();
    const savedSource = body.replace('收到后', '收到新文字后');
    assert.equal(await page.locator(editor).evaluate(node => node.CodeMirror.getValue()), savedSource);
    assert.equal(await page.locator('.zen-rendered-block img').count(), 0);
    await page.locator('[data-record-mode=live]').click();
    await page.waitForFunction(() => !!document.querySelector('.zen-rendered-block img')?.naturalWidth);
    assert.equal(await page.locator(editor).evaluate(node => node.CodeMirror.getValue()), savedSource);
    assert.deepEqual(errors, []);
    console.log('PASS: Markdown source ranges, cursor reveal, nested formatting, blocks, and stable image nodes.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
