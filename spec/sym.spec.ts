import { getNormalizedSymFileName, getNormalizedSymModuleName, getStoredFileName, getSymFileInfo, getSymFileNameForDebugFile, getSymFileNameForModule } from '../src/sym';

describe('sym', () => {
    describe('getSymFileInfo', () => {
        it('should get debug id for file with a 33 character debug id', async () => {
            const expected = '83AE77A7796BDF7DCE8CE3564B3B5D650';

            const { dbgId } = await getSymFileInfo('./spec/support/android.sym');

            expect(dbgId).toBe(expected);
        });

        it('should get debug id for file with a 34 character debug id', async () => {
            const expected = '9DD7CE5C705C45B09BEE297B84B5B9881c';

            const { dbgId } = await getSymFileInfo('./spec/support/windows.sym');

            expect(dbgId).toBe(expected);
        });

        it('should get module name for file with line feeds', async () => {
            const expected = 'libc++_shared.so';

            const { moduleName } = await getSymFileInfo('./spec/support/android.sym');

            expect(moduleName).toBe(expected);
        });

        it('should get module name for file with spaces in module name', async () => {
            const expected = 'Electron Helper (GPU)';

            const { moduleName } = await getSymFileInfo('./spec/support/spaces.sym');

            expect(moduleName).toBe(expected);
        });

        it('should get module name for file with line feeds and carriage returns', async () => {
            const expected = 'windows.pdb';

            const { moduleName } = await getSymFileInfo('./spec/support/windows.sym');

            expect(moduleName).toBe(expected);
        });

        it('should get module name for file with .dylib.dSYM extension', async () => {
            const expected = 'liba.dylib';

            const { moduleName } = await getSymFileInfo('./spec/support/liba.dylib.sym');

            expect(moduleName).toBe(expected);
        });
    });

    describe('getNormalizedSymModuleName', () => {
        it('should get normalized sym module name for file with .dylib.dSYM extension', () => {
            const expected = 'liba.dylib';

            const normalizedSymModuleName = getNormalizedSymModuleName('liba.dylib.dSYM');

            expect(normalizedSymModuleName).toBe(expected);
        });

        it('should get normalized sym module name for file with .app.dSYM extension', () => {
            const expected = 'Electron';

            const normalizedSymModuleName = getNormalizedSymModuleName('Electron.app.dSYM');

            expect(normalizedSymModuleName).toBe(expected);
        });

        it('should get normalized sym module name for file with .so extension', () => {
            const expected = 'liba.so';

            const normalizedSymModuleName = getNormalizedSymModuleName('liba.so');

            expect(normalizedSymModuleName).toBe(expected);
        });

        it('should get normalized sym module name for file with .so.0 extension', () => {
            const expected = 'liba.so.0';

            const normalizedSymModuleName = getNormalizedSymModuleName('liba.so.0');

            expect(normalizedSymModuleName).toBe(expected);
        });
        
        it('should get normalized sym file name for file with a .pdb extension', () => {
            const expected = 'windows.pdb';

            const normalizedSymModuleName = getNormalizedSymModuleName('windows.pdb');

            expect(normalizedSymModuleName).toBe(expected);
        });

        it('should get normalized sym module name for file with a .so.2.debug extension', () => {
            const expected = 'linux.so.2';

            const normalizedSymModuleName = getNormalizedSymModuleName('linux.so.2.debug');

            expect(normalizedSymModuleName).toBe(expected);
        });

        it('should get normalized sym module name for file with a .debug extension', () => {
            const expected = 'linux';

            const normalizedSymModuleName = getNormalizedSymModuleName('linux.debug');

            expect(normalizedSymModuleName).toBe(expected);
        });
    });

    describe('getNormalizedSymFileName', () => {
        it('should get normalized sym file name for file with .dylib.dSYM extension', () => {
            const expected = 'liba.dylib.sym';

            const normalizedSymFileName = getNormalizedSymFileName('liba.dylib.dSYM');

            expect(normalizedSymFileName).toBe(expected);
        });

        it('should get normalized sym file name for file with .app.dSYM extension', () => {
            const expected = 'Electron.sym';

            const normalizedSymFileName = getNormalizedSymFileName('Electron.app.dSYM');

            expect(normalizedSymFileName).toBe(expected);
        });

        it('should get normalized sym file name for file with .so extension', () => {
            const expected = 'liba.so.sym';

            const normalizedSymFileName = getNormalizedSymFileName('liba.so');

            expect(normalizedSymFileName).toBe(expected);
        });

        it('should get normalized sym file name for file with .so.0 extension', () => {
            const expected = 'liba.so.0.sym';

            const normalizedSymFileName = getNormalizedSymFileName('liba.so.0');

            expect(normalizedSymFileName).toBe(expected);
        });
        
        it('should get normalized sym file name for file with a .pdb extension', () => {
            const expected = 'windows.sym';

            const normalizedSymFileName = getNormalizedSymFileName('windows.pdb');

            expect(normalizedSymFileName).toBe(expected);
        });

        it('should get normalized sym file name for file with a .so.2.debug extension', () => {
            const expected = 'linux.so.2.sym';

            const normalizedSymFileName = getNormalizedSymFileName('linux.so.2.debug');

            expect(normalizedSymFileName).toBe(expected);
        });

        it('should get normalized sym file name for file with a .debug extension', () => {
            const expected = 'linux.sym';

            const normalizedSymFileName = getNormalizedSymFileName('linux.debug');

            expect(normalizedSymFileName).toBe(expected);
        });
    });

    describe('getSymFileNameForDebugFile', () => {
        it.each([
            ['clockwork_desktop.pdb', 'clockwork_desktop.sym'],
            ['electron.exe.pdb', 'electron.exe.sym'],
            ['BugSplat.PDB', 'BugSplat.sym'],
            ['libc++_shared.so', undefined],
            ['liba.dylib', undefined],
        ])('should map %s to %s', (debugFileName, expected) => {
            expect(getSymFileNameForDebugFile(debugFileName)).toBe(expected);
        });
    });

    describe('module names with a dot', () => {
        it.each([
            ['addon.node', 'addon.node'],
            ['hello.elf', 'hello.elf'],
            ['crasher.exe', 'crasher.exe'],
            ['my.sound.dll', 'my.sound.dll'],
            ['BugSplat.PDB', 'BugSplat.PDB'],
            ['Electron Framework', 'Electron Framework'],
            ['Foo.framework.dSYM', 'Foo'],
            ['a.app.DSYM.debug', 'a'],
            ['..', ''],
            ['.', ''],
            ['../..', ''],
            ['C:\\temp\\..', ''],
        ])('should keep %s as %s', (moduleName, expected) => {
            expect(getNormalizedSymModuleName(moduleName)).toBe(expected);
        });
    });

    describe('getSymFileNameForModule', () => {
        it.each([
            ['addon.node', 'addon.node.sym'],
            ['libfoo.so.1', 'libfoo.so.1.sym'],
            ['Electron Framework', 'Electron Framework.sym'],
            ['my_app.pdb', 'my_app.sym'],
            ['BugSplat.PDB', 'BugSplat.sym'],
            ['electron.exe.pdb', 'electron.exe.sym'],
            ['.pdb', '.pdb.sym'],
        ])('should name the .sym file for %s %s', (moduleName, expected) => {
            expect(getSymFileNameForModule(moduleName)).toBe(expected);
        });
    });

    describe('getNormalizedSymFileName for names with a dot', () => {
        it.each([
            ['addon.node', 'addon.node.sym'],
            ['hello.elf', 'hello.elf.sym'],
            ['Electron.app.dSYM', 'Electron.sym'],
        ])('should map %s to %s', (fileName, expected) => {
            expect(getNormalizedSymFileName(fileName)).toBe(expected);
        });
    });

    describe('getStoredFileName', () => {
        it('should store a .sym file under the name its module calls for', () => {
            expect(getStoredFileName('/out/addon.sym', 'addon.node')).toBe('addon.node.sym');
            expect(getStoredFileName('/out/BsSndRpt.sym', 'BsSndRpt.pdb')).toBe('BsSndRpt.sym');
        });

        it('should keep the name of any other file', () => {
            expect(getStoredFileName('/out/app.pdb', 'app.pdb')).toBe('app.pdb');
            expect(getStoredFileName('/out/libfoo.so', 'libfoo.so')).toBe('libfoo.so');
            expect(getStoredFileName('/out/main.js.map', 'main.js.map')).toBe('main.js.map');
        });

        it('should keep the name of a .sym file without a module', () => {
            expect(getStoredFileName('/out/unreal.sym', '')).toBe('unreal.sym');
        });
    });
});
