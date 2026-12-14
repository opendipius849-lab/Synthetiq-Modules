import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {rewritePlaylist,runtime} from './server.mjs';

test('packaged module converts upstream anime metadata into a searchable card', async () => {
  const module = runtime(false, async (url, opts) => {
    assert.equal(url.hostname,'graphql.anilist.co');
    assert.equal(opts.method,'POST');
    const media = {id:145064, idMal:51009, title:{english:'Jujutsu Kaisen Season 2'}, seasonYear:2023};
    const response = Readable.from([Buffer.from(JSON.stringify({data:{Page:{media:[media]}}}))]);
    response.statusCode=200;response.headers={'content-type':'application/json'};
    return {response};
  });
  const cards = await module.searchResults('Jujutsu Kaisen');
  assert.equal(cards.length,1);
  assert.equal(cards[0].anilistId,145064);
});

test('playlist rewrites segment and quoted key URLs without dropping query strings', () => {
  const rewritten = rewritePlaylist('#EXTM3U\r\n#EXT-X-KEY:METHOD=AES-128,URI="../key?sig=a"\r\ns.ts?sig=b\r\n', 'https://media.example/hls/index.m3u8', url => '/media/'+encodeURIComponent(url));
  assert.match(rewritten,/URI="\/media\/https%3A%2F%2Fmedia.example%2Fkey%3Fsig%3Da"/);
  assert.match(rewritten,/\/media\/https%3A%2F%2Fmedia.example%2Fhls%2Fs.ts%3Fsig%3Db/);
});

test('playlist rejects non-HTTPS references', () => {
  assert.throws(()=>rewritePlaylist('#EXTM3U\nhttp://example.com/test.ts','https://media.example/', url=>url), /Invalid upstream URL/);
});
