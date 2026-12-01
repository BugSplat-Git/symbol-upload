import firstline from 'firstline';
import { rename } from 'node:fs/promises';
import { basename, dirname, extname, join, win32 } from 'node:path';

export async function getSymFileInfo(
  path: string
): Promise<{ dbgId: string; moduleName: string }> {
  try {
    const firstLine = await firstline(path);
    const matches = Array.from(
      firstLine?.matchAll(/([0-9a-fA-F]{33,34})\s+(.*)$/gm)
    );
    const dbgId = matches?.at(0)?.at(1) || '';
    const moduleNameWithExt = matches?.at(0)?.at(2) || '';
    const moduleName = getNormalizedSymModuleName(moduleNameWithExt);
    return {
      dbgId,
      moduleName,
    };
  } catch {
    console.log(`Could not get first line for ${path}, skipping...`);
    return {
      dbgId: '',
      moduleName: '',
    };
  }
}

// Stack walkers look a module's symbols up as <debug file>/<debug id>/<leaf>, where the leaf is the
// debug file with a trailing .pdb replaced by .sym, or with .sym appended to any other name
// (Breakpad's SimpleSymbolSupplier, rust-minidump's breakpad_sym_lookup). dump_syms writes that
// debug file on the MODULE line: the PDB on Windows, otherwise the binary's DT_SONAME, dylib
// install name or file name. So the name is kept as it is (addon.node, libfoo.so.1, my_app.pdb),
// except for lines that name a separate debug file instead of the binary: a trailing .debug is
// dropped (libfoo.so.2.debug), and so is a trailing .dSYM with the .app or .framework before it
// (node-dump-syms writes App.app.dSYM for App).
export function getNormalizedSymModuleName(moduleName: string): string {
  let name = win32.basename(moduleName);
  let bundle = false;
  for (;;) {
    if (/\.debug$/i.test(name)) {
      name = name.slice(0, -'.debug'.length);
    } else if (/\.dsym$/i.test(name)) {
      name = name.slice(0, -'.dsym'.length);
      bundle = true;
    } else {
      break;
    }
  }
  if (bundle) {
    name = name.replace(/\.(app|framework)$/i, '');
  }
  // The name becomes a folder in --localPath and on the symbol server; it must not climb out.
  return name === '.' || name === '..' ? '' : name;
}

// The .sym file name stack walkers look for under <module>/<debug id>/, given the module name as
// getNormalizedSymModuleName returns it: my_app.pdb -> my_app.sym, addon.node -> addon.node.sym.
export function getSymFileNameForModule(moduleName: string): string {
  return /.\.pdb$/i.test(moduleName) ? `${moduleName.slice(0, -4)}.sym` : `${moduleName}.sym`;
}

// The name BugSplat stores a symbol file under. A .sym file is looked up by its module's name, not
// by what it is called, so dump_syms output named addon.sym for module addon.node is stored as
// addon.node.sym. Every other file keeps its name.
export function getStoredFileName(path: string, moduleName: string): string {
  const isSym = extname(path).toLowerCase() === '.sym';
  return isSym && moduleName ? getSymFileNameForModule(moduleName) : basename(path);
}

// The name a .sym file dumped from `path` starts with, before its MODULE line is read.
export function getNormalizedSymFileName(path: string): string {
  return getSymFileNameForModule(getNormalizedSymModuleName(basename(path)));
}

// Symbols for a Windows module are looked up as <pdb name>/<debug id>/<pdb name, .pdb -> .sym>,
// and the .pdb's name can differ from the binary's (Cargo: my-app.exe, my_app.pdb).
export function getSymFileNameForDebugFile(debugFileName: string): string | undefined {
  const name = win32.basename(debugFileName);
  return /.\.pdb$/i.test(name) ? `${name.slice(0, -4)}.sym` : undefined;
}

// Renames a .sym written by dump_syms to the name its MODULE line calls for.
export async function nameSymFileAfterDebugFile(symFilePath: string): Promise<string> {
  const { moduleName } = await getSymFileInfo(symFilePath);
  const symFileName = moduleName ? getSymFileNameForModule(moduleName) : undefined;
  if (!symFileName || symFileName === basename(symFilePath)) {
    return symFilePath;
  }
  const renamedPath = join(dirname(symFilePath), symFileName);
  await rename(symFilePath, renamedPath);
  return renamedPath;
}
