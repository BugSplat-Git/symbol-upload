import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createSymbolFileInfos, filterSymbolFilePaths, onePerDestination } from '../src/info';
import { safeRemoveTmp, tmpDir } from '../src/tmp';

describe('info', () => {
  describe('filterSymbolFilePaths', () => {
    it('should drop directories', async () => {
      await expect(
        filterSymbolFilePaths([
          'spec/support',
          'spec/support/bugsplat.xcarchive',
          'spec/support/dir with spaces',
          'spec/support/windows.sym',
        ])
      ).resolves.toEqual(['spec/support/windows.sym']);
    });

    it('should keep dSYM bundles', async () => {
      await expect(
        filterSymbolFilePaths([
          'spec/support/bugsplat.app.dSYM',
          'spec/support/libggcurl.dylib.dSYM',
        ])
      ).resolves.toEqual([
        'spec/support/bugsplat.app.dSYM',
        'spec/support/libggcurl.dylib.dSYM',
      ]);
    });

    it('should keep files and preserve order', async () => {
      const paths = [
        'spec/support/windows.sym',
        'spec/support/bugsplat.pdb',
        'spec/support/bugsplat.elf',
      ];
      await expect(filterSymbolFilePaths(paths)).resolves.toEqual(paths);
    });

    it('should drop directories whose extension merely starts with .dsym', async () => {
      const notABundle = join(tmpDir, 'weird.dsym2');
      await mkdir(notABundle, { recursive: true });

      try {
        await expect(filterSymbolFilePaths([notABundle])).resolves.toEqual([]);
      } finally {
        await safeRemoveTmp();
      }
    });

    it('should surface stat errors instead of deferring them', async () => {
      await expect(
        filterSymbolFilePaths(['spec/support/does-not-exist.sym'])
      ).rejects.toThrow('ENOENT');
    });
  });

  describe('createSymbolFileInfos', () => {
    it.each(['MyGame.symbols.json', 'MyGame.wasm.map'])('should return %s without a dbgId', async (fileName) => {
      const path = join(tmpDir, fileName);
      await mkdir(tmpDir, { recursive: true });
      await writeFile(path, '{}');

      try {
        await expect(createSymbolFileInfos(path)).resolves.toEqual([
          { path, dbgId: '', moduleName: fileName },
        ]);
      } finally {
        await safeRemoveTmp();
      }
    });

    it('should not read an Emscripten .js.symbols map as a Breakpad .sym file', async () => {
      const path = join(tmpDir, 'game.js.symbols');
      await mkdir(tmpDir, { recursive: true });
      await writeFile(path, '0:__wasi_fd_write\n1:main\n');

      try {
        await expect(createSymbolFileInfos(path)).resolves.toEqual([{ path, dbgId: '', moduleName: 'game.js.symbols' }]);
      } finally {
        await safeRemoveTmp();
      }
    });
  });

  describe('onePerDestination', () => {
    it('should upload .sym files that land on one name once, keeping the larger', async () => {
      const dir = join(tmpDir, `one-per-destination-${Date.now()}`);
      await mkdir(dir, { recursive: true });
      const publicSym = join(dir, 'public.sym');
      const fullSym = join(dir, 'full.sym');
      const otherSym = join(dir, 'other.sym');
      const map = join(dir, 'main.js.map');
      await writeFile(publicSym, 'MODULE');
      await writeFile(fullSym, 'MODULE with every FUNC record');
      await writeFile(otherSym, 'MODULE');
      await writeFile(map, '{}');

      const kept = await onePerDestination([
        { path: publicSym, moduleName: 'addon.node', dbgId: 'ABC1' },
        { path: fullSym, moduleName: 'addon.node', dbgId: 'ABC1' },
        { path: otherSym, moduleName: 'addon.node', dbgId: 'DEF2' },
        { path: map, moduleName: 'main.js.map', dbgId: '' },
      ]);

      expect(kept.map((info) => info.path)).toEqual([fullSym, otherSym, map]);
    });

    it('should keep ids that differ only in case, since they are stored in different folders', async () => {
      const dir = join(tmpDir, `one-per-destination-case-${Date.now()}`);
      await mkdir(dir, { recursive: true });
      const upper = join(dir, 'upper.sym');
      const lower = join(dir, 'lower.sym');
      await writeFile(upper, 'MODULE');
      await writeFile(lower, 'MODULE with every FUNC record');

      const kept = await onePerDestination([
        { path: upper, moduleName: 'addon.node', dbgId: 'ABC1' },
        { path: lower, moduleName: 'addon.node', dbgId: 'abc1' },
      ]);

      expect(kept.map((info) => info.path)).toEqual([upper, lower]);
    });
  });
});
