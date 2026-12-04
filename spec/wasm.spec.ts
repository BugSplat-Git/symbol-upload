import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createSymbolFileInfos } from '../src/info';
import { safeRemoveTmp, tmpDir } from '../src/tmp';
import { findWasmModule, isWasmNameMapFile, tryGetWasmBuildId } from '../src/wasm';

const sha1 = 'fc3655e8487467cf9276ac390a4f4af26d6e3732';

function leb(value: number): number[] {
  const bytes: number[] = [];
  do {
    const byte = value & 0x7f;
    value >>>= 7;
    bytes.push(value ? byte | 0x80 : byte);
  } while (value);
  return bytes;
}

function section(id: number, body: number[]): number[] {
  return [id, ...leb(body.length), ...body];
}

function custom(name: string, payload: number[]): number[] {
  return section(0, [...leb(name.length), ...Buffer.from(name), ...payload]);
}

function buildIdSection(id: Buffer): number[] {
  return custom('build_id', [...leb(id.length), ...id]);
}

function wasm(...sections: number[][]): Buffer {
  return Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sections.flat()]);
}

describe('wasm', () => {
  const dir = join(tmpDir, 'wasm');

  async function write(name: string, contents: Buffer | string = '{}'): Promise<string> {
    const path = join(dir, name);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, contents);
    return path;
  }

  beforeEach(async () => mkdir(dir, { recursive: true }));
  afterEach(async () => rm(dir, { recursive: true, force: true }));
  afterAll(async () => safeRemoveTmp());

  describe('tryGetWasmBuildId', () => {
    it('should read the build_id section wherever it sits', async () => {
      const path = await write('game.wasm', wasm(
        section(1, [0]),
        custom('producers', [0]),
        section(10, new Array(300).fill(0)),
        buildIdSection(Buffer.from(sha1, 'hex')),
        custom('name', [1, 2, 3]),
      ));

      await expect(tryGetWasmBuildId(path)).resolves.toBe(sha1);
    });

    it('should cut a long id to 20 bytes and keep a short one', async () => {
      const long = await write('long.wasm', wasm(buildIdSection(Buffer.from(Array.from({ length: 32 }, (_, i) => i)))));
      const short = await write('short.wasm', wasm(buildIdSection(Buffer.from([0xab, 0xcd]))));

      await expect(tryGetWasmBuildId(long)).resolves.toBe('000102030405060708090a0b0c0d0e0f10111213');
      await expect(tryGetWasmBuildId(short)).resolves.toBe('abcd');
    });

    it('should return an empty id without the section, for a truncated module and for another file', async () => {
      const none = await write('none.wasm', wasm(section(1, [0]), custom('sourceMappingURL', [3, 97, 46, 109])));
      const truncated = await write('truncated.wasm', wasm(section(10, new Array(64).fill(0))).subarray(0, 40));
      const text = await write('text.wasm', 'not a wasm module');

      await expect(tryGetWasmBuildId(none)).resolves.toBe('');
      await expect(tryGetWasmBuildId(truncated)).resolves.toBe('');
      await expect(tryGetWasmBuildId(text)).resolves.toBe('');
      await expect(tryGetWasmBuildId(join(dir, 'missing.wasm'))).resolves.toBe('');
    });
  });

  describe('isWasmNameMapFile', () => {
    it.each(['game.symbols.json', 'Build/game.js.symbols', 'game.symbols', 'GAME.SYMBOLS'])('should match %s', (path) => {
      expect(isWasmNameMapFile(path)).toBe(true);
    });

    it.each(['windows.sym', 'game.json', 'LineNumberMappings-webgl.json', 'game.wasm.map', 'symbols', '.symbols.json'])('should not match %s', (path) => {
      expect(isWasmNameMapFile(path)).toBe(false);
    });
  });

  describe('findWasmModule', () => {
    it.each([
      ['game.symbols.json', 'game.wasm'],
      ['game.js.symbols', 'game.wasm'],
      ['game.symbols', 'game.wasm'],
      ['game.wasm.map', 'game.wasm'],
      ['My Game.WASM.MAP', 'My Game.wasm'],
    ])('should find the .wasm beside %s', async (name, moduleName) => {
      const module = await write(moduleName, wasm());
      const path = await write(name);

      await expect(findWasmModule(path)).resolves.toBe(module);
    });

    it('should find the only .wasm beside LineNumberMappings-webgl.json', async () => {
      const mappings = await write('LineNumberMappings-webgl.json');
      await expect(findWasmModule(mappings)).resolves.toBeUndefined();

      const module = await write('game.wasm', wasm());
      await mkdir(join(dir, 'archived.wasm'));
      await expect(findWasmModule(mappings)).resolves.toBe(module);

      await write('other.wasm', wasm());
      await expect(findWasmModule(mappings)).resolves.toBeUndefined();
    });

    it('should not pair other files with a .wasm', async () => {
      await write('game.wasm', wasm());

      await expect(findWasmModule(await write('other.symbols.json'))).resolves.toBeUndefined();
      await expect(findWasmModule(await write('game.js.map'))).resolves.toBeUndefined();
      await expect(findWasmModule(await write('LineNumberMappings.json'))).resolves.toBeUndefined();
    });
  });

  describe('createSymbolFileInfos', () => {
    it('should store wasm symbol files under the build id of the .wasm beside them', async () => {
      const module = await write('game.wasm', wasm(buildIdSection(Buffer.from(sha1, 'hex'))));
      const paths = await Promise.all(['game.symbols.json', 'game.js.symbols', 'game.wasm.map', 'LineNumberMappings-webgl.json'].map((name) => write(name)));

      for (const path of paths) {
        await expect(createSymbolFileInfos(path)).resolves.toEqual([{ path, dbgId: sha1, moduleName: 'game.wasm' }]);
      }
      await expect(createSymbolFileInfos(module)).resolves.toEqual([{ path: module, dbgId: sha1, moduleName: 'game.wasm' }]);
    });

    it('should leave wasm symbol files without a build id to go by with an empty debug id', async () => {
      await write('game.wasm', wasm(section(1, [0])));
      const names = await write('game.symbols.json');
      const lonely = await write('lonely/game.wasm.map');

      await expect(createSymbolFileInfos(names)).resolves.toEqual([{ path: names, dbgId: '', moduleName: 'game.symbols.json' }]);
      await expect(createSymbolFileInfos(lonely)).resolves.toEqual([{ path: lonely, dbgId: '', moduleName: 'game.wasm.map' }]);
    });
  });
});
