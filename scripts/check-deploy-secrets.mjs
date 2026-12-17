import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const patterns = new Map([
    ['OpenAI', /\bsk-(?:(?:proj|svcacct|admin)-)?[a-z0-9_-]{32,}/i],
    ['clave OpenAI codificada', /\bc2stcHJvai[A-Za-z0-9+/=]{32,}/],
    ['Mercado Pago', /\bAPP_USR-[0-9A-Za-z-]{30,}/],
    ['token de GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
    ['clave privada', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
    ['clave de Stripe', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{18,}/],
]);

export function rejectSecrets(files) {
    const findings = [];
    for (const file of files) {
        const content = fs.readFileSync(file);
        const value = (content[0] === 255 && content[1] === 254) ? content.toString('utf16le')
            : (content[0] === 254 && content[1] === 255) ? Buffer.from(content).swap16().toString('utf16le')
            : content.toString('utf8');
        for (const [label, pattern] of patterns) {
            if (pattern.test(value)) findings.push(`${file} (${label})`);
        }
    }
    if (findings.length) throw new Error('Posibles credenciales. Se canceló el despliegue.\n' + findings.join('\n'));
}

function filesBelow(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const target = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error('Enlace simbólico en el paquete: ' + target);
        return entry.isDirectory() ? filesBelow(target) : entry.isFile() ? [target] : [];
    });
}

export function rejectSecretsInDirectory(directory) {
    rejectSecrets(filesBelow(directory));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        for (const argument of process.argv.slice(2)) {
            if (argument === '--tracked') {
                const result = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
                if (result.status !== 0) throw new Error('No se pudo leer la lista de archivos de Git');
                rejectSecrets(result.stdout.split('\0').filter(file => file && fs.lstatSync(file).isFile()));
            } else {
                rejectSecretsInDirectory(argument);
            }
        }
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
