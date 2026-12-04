import { stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { getDSymFileInfos } from "./dsym";
import { tryGetElfUUID } from "./elf";
import { tryGetGuid } from "./guid";
import { getStoredFileName, getSymFileInfo } from "./sym";

export type SymbolFileInfo = {
    path: string;
    moduleName: string;
    dbgId: string;
}

export async function filterSymbolFilePaths(symbolFilePaths: string[]): Promise<string[]> {
    const keep = await Promise.all(
        symbolFilePaths.map(async (path) => {
            const isFolder = await stat(path).then((stats) => stats.isDirectory());
            return !isFolder || isDsymBundlePath(path);
        })
    );
    return symbolFilePaths.filter((_, i) => keep[i]);
}

export async function createSymbolFileInfos(symbolFilePath: string): Promise<SymbolFileInfo[]> {
    const path = symbolFilePath;
    const isFolder = await stat(path).then((stats) => stats.isDirectory());
    const extLowerCase = extname(path).toLowerCase();
    const isSymFile = extLowerCase.includes('.sym') && !isWasmNameMapFile(path) && !isFolder;
    const isPeOrPdbFile = (extLowerCase.includes('.pdb') || extLowerCase.includes('.exe') || extLowerCase.includes('.dll')) && !isFolder;
    const isDsymBundle = isDsymBundlePath(path);
    const isElfFile = elfExtensions.includes(extLowerCase) && !isFolder;

    if (isPeOrPdbFile) {
        const dbgId = await tryGetGuid(path);
        const moduleName = basename(path);
        return [{
            path,
            dbgId,
            moduleName,
        } as SymbolFileInfo];
    }

    if (isSymFile) {
        const { dbgId, moduleName } = await getSymFileInfo(path);
        return [{
            path,
            dbgId,
            moduleName,
        } as SymbolFileInfo];
    }

    if (isDsymBundle) {
        return getDSymFileInfos(path);
    }

    if (isElfFile) {
        const dbgId = await tryGetElfUUID(path);
        const moduleName = basename(path);
        return [{
            path,
            dbgId,
            moduleName,
        } as SymbolFileInfo];
    }

    const dbgId = '';
    const moduleName = basename(path);
    return [{
        path,
        dbgId,
        moduleName,
    } as SymbolFileInfo];
}

// <name>.symbols.json (Unity WebGL), <name>.js.symbols and <name>.symbols (Emscripten --emit-symbol-map)
export function isWasmNameMapFile(path: string): boolean {
    return /\.(symbols\.json|js\.symbols|symbols)$/i.test(basename(path));
}

// Files stored under the same module, debug id and name would overwrite each other on the symbol
// server or in a local copy: a .sym file is named after its module, so full.sym and public.sym
// dumped from one binary land on the same name. Keep the larger, which has the most symbols.
export async function onePerDestination(symbolFileInfos: SymbolFileInfo[]): Promise<SymbolFileInfo[]> {
    const kept: SymbolFileInfo[] = [];
    const sizes: number[] = [];
    const positions = new Map<string, number>();
    for (const info of symbolFileInfos) {
        if (!info.dbgId) {
            kept.push(info);
            sizes.push(0);
            continue;
        }
        // The id keeps its case, as the copy's folder does: on a case-sensitive file system
        // ABC1 and abc1 are two destinations.
        const key = [info.dbgId, info.moduleName, getStoredFileName(info.path, info.moduleName)].join('\n');
        const size = await stat(info.path).then((stats) => stats.size, () => 0);
        const position = positions.get(key);
        if (position === undefined) {
            positions.set(key, kept.length);
            kept.push(info);
            sizes.push(size);
        } else if (size > sizes[position]) {
            kept[position] = info;
            sizes[position] = size;
        }
    }
    return kept;
}

function isDsymBundlePath(path: string): boolean {
    return extname(path).toLowerCase() === '.dsym';
}

const elfExtensions = ['.elf', '.self', '.prx', '.sprx', '.nss', '.nrs', '.bin'];