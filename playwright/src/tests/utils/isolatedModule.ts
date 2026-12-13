import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const noop=()=>{};

const REPO_ROOTS=[
  path.resolve(__dirname,'../../../..'),
  path.resolve(__dirname,'../../repo_src')
];

export const resolveRepoFile=(relPath:string):string=>{
  for (const root of REPO_ROOTS) {
    const candidate=path.resolve(root,relPath);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  // Запасной путь для каталогов backend_l2/{services,configs,db_apis}, копируемых в корень playwright/src
  if (relPath.startsWith('backend_l2/')) {
    const fallback=path.resolve(__dirname,'../..',relPath.slice('backend_l2/'.length));
    if (fs.existsSync(fallback)) {
      return fallback;
    }
  }
  throw new Error(`Исходный файл не найден: ${relPath}`);
};

// Берём код из репозитория или из копии run_pw.sh. Все зависимости передаются явно,
// чтобы модули L1 и L2 не запускали собственные подключения при загрузке.
export function runIsolated(
  relFile:string,
  mocks:Record<string,any>,
  globals:Record<string,any>={},
  appendCode=''
):any {
  const filename=resolveRepoFile(relFile),
        mod={exports:{}};
  vm.runInNewContext(`${fs.readFileSync(filename,'utf8')}\n${appendCode}`,{
    module:mod,
    exports:mod.exports,
    require:(name:string)=>{
      if (!Object.prototype.hasOwnProperty.call(mocks,name)) {
        throw new Error(`Не подменён модуль ${name} при загрузке ${relFile}`);
      }
      return mocks[name];
    },
    Buffer,
    Uint8Array,
    AbortController,
    AbortSignal,
    URL,
    console:{log:noop,warn:noop,error:noop},
    setTimeout:noop,
    clearTimeout:noop,
    setInterval:()=>({unref:noop}),
    clearInterval:noop,
    queueMicrotask,
    ...globals
  },{filename});
  return mod.exports;
}
