import { FileHandle, open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';

const wasmMagic = 0x6d736100;
const buildIdLength = 20;

// <name>.symbols.json (Unity WebGL), <name>.js.symbols and <name>.symbols (Emscripten --emit-symbol-map)
const nameMapSuffixes = ['.symbols.json', '.js.symbols', '.symbols'];
const sourceMapSuffix = '.wasm.map';
const unityWebGLLineNumberMappings = 'linenumbermappings-webgl.json';

export function isWasmFile(path: string): boolean {
    return extname(path).toLowerCase() === '.wasm';
}

export function isWasmNameMapFile(path: string): boolean {
    return nameMapSuffixes.some((suffix) => withoutSuffix(basename(path), suffix) !== undefined);
}

// The module's build_id custom section, which wasm-ld writes for --build-id, as lowercase hex and
// cut to 20 bytes like an ELF build id. Empty when the file is not a wasm module or has no such
// section. Only section headers and the id are read.
export async function tryGetWasmBuildId(path: string): Promise<string> {
    let file: FileHandle | undefined;
    try {
        file = await open(path, 'r');
        const { size } = await file.stat();
        const header = await readAt(file, 0, 8);
        if (header.length < 8 || header.readUInt32LE(0) !== wasmMagic) {
            return '';
        }

        let offset = 8;
        while (offset < size) {
            const head = await readAt(file, offset, 6);
            const length = readLeb(head, 1);
            if (!length) {
                return '';
            }

            const body = offset + length.next;
            const end = body + length.value;
            if (end > size) {
                return '';
            }

            if (head[0] === 0) {
                const id = readBuildId(await readAt(file, body, Math.min(length.value, 64)), length.value);
                if (id) {
                    return id;
                }
            }

            offset = end;
        }
    } catch (error) {
        console.log(`Could not get build id for ${path}...`);
    } finally {
        await file?.close();
    }

    return '';
}

// The .wasm whose build id a WebAssembly symbol file is stored under: <name>.wasm beside
// <name>.symbols.json, <name>.js.symbols, <name>.symbols or <name>.wasm.map, or the only .wasm
// beside Unity's LineNumberMappings-webgl.json.
export async function findWasmModule(path: string): Promise<string | undefined> {
    const name = basename(path);
    const folder = dirname(path);

    if (name.toLowerCase() === unityWebGLLineNumberMappings) {
        const modules = (await readdir(folder, { withFileTypes: true }))
            .filter((entry) => entry.isFile() && isWasmFile(entry.name));
        return modules.length === 1 ? join(folder, modules[0].name) : undefined;
    }

    const base = [...nameMapSuffixes, sourceMapSuffix]
        .map((suffix) => withoutSuffix(name, suffix))
        .find((base) => base !== undefined);
    if (base === undefined) {
        return undefined;
    }

    const module = join(folder, `${base}.wasm`);
    const isFile = await stat(module).then((stats) => stats.isFile(), () => false);
    return isFile ? module : undefined;
}

function withoutSuffix(name: string, suffix: string): string | undefined {
    return name.length > suffix.length && name.toLowerCase().endsWith(suffix)
        ? name.slice(0, name.length - suffix.length)
        : undefined;
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
}

// A custom section's body is its name and then its payload; build_id's payload is the id's
// length and the id.
function readBuildId(body: Buffer, sectionLength: number): string {
    const name = readLeb(body, 0);
    if (!name || body.subarray(name.next, name.next + name.value).toString('latin1') !== 'build_id') {
        return '';
    }

    const id = readLeb(body, name.next + name.value);
    if (!id || id.value === 0 || id.next + id.value > sectionLength) {
        return '';
    }

    const bytes = body.subarray(id.next, id.next + Math.min(id.value, buildIdLength));
    return bytes.length === Math.min(id.value, buildIdLength) ? bytes.toString('hex') : '';
}

function readLeb(buffer: Buffer, offset: number): { value: number, next: number } | undefined {
    let value = 0;
    for (let index = 0; index < 5 && offset + index < buffer.length; index++) {
        const byte = buffer[offset + index];
        value += (byte & 0x7f) * 2 ** (7 * index);
        if ((byte & 0x80) === 0) {
            return { value, next: offset + index + 1 };
        }
    }
    return undefined;
}
