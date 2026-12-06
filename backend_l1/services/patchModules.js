'use strict';
const fs=require('fs'),
      path=require('path');

//подмена файлов пакетов в node_modules исправленными версиями из libsOverride
//(npm ci восстанавливает исходные файлы пакетов, поэтому подмена выполняется при каждом запуске)
const pathRoot=path.dirname(__dirname);
const patches=[
  {
    //web-push: отправка уведомлений и на http-адреса (исходный файл умеет только https)
    from:path.join(pathRoot,'libsOverride','web-push-lib.js'),
    to:path.join(pathRoot,'node_modules','web-push','src','web-push-lib.js'),
    //версия пакета, из которой сделан исправленный файл: в другой версии остальные файлы пакета
    //могли измениться, и старый файл поверх них сломал бы пакет целиком
    pkg:'web-push',
    version:'3.6.7'
  }
];

//версия установленного пакета (null - пакет не установлен)
const pkgVersion=(pkg)=>{
  try {
    return JSON.parse(fs.readFileSync(path.join(pathRoot,'node_modules',pkg,'package.json'),'utf8')).version || null;
  } catch (err) {
    return null;
  }
}

//применить подмены; вызывать в главном процессе до запуска воркеров (воркеры загружают пакеты при старте).
//Файл, уже совпадающий с исправленным, не перезаписывается; запись атомарная (временный файл + rename),
//поэтому процесс, читающий модуль в этот момент, не увидит наполовину записанный файл.
//Ошибка подмены не останавливает запуск: пакет работает в исходном виде, причина - в журнале
const applyPatches=()=>{
  for (const patch of patches) {
    const name=path.relative(pathRoot,patch.to);
    try {
      if (!fs.existsSync(patch.from)) {
        console.error(`patchModules: нет файла ${path.relative(pathRoot,patch.from)}`);
        continue;
      }
      const version=pkgVersion(patch.pkg);
      if (version===null) {
        console.error(`patchModules: пакет ${patch.pkg} не установлен - ${name} не подменён`);
        continue;
      }
      if (version!==patch.version) {
        console.error(`patchModules: ${patch.pkg} ${version} вместо ${patch.version} - ${name} не подменён`
          +` (обновите ${path.relative(pathRoot,patch.from)} под новую версию и version в services/patchModules.js)`);
        continue;
      }
      const content=fs.readFileSync(patch.from);
      if ((fs.existsSync(patch.to)) && (fs.readFileSync(patch.to).equals(content))) {
        continue;
      }
      const tmp=`${patch.to}.tmp-${process.pid}`;
      try {
        fs.writeFileSync(tmp,content);
        fs.renameSync(tmp,patch.to);
      } catch (err) {
        fs.rmSync(tmp,{force:true});
        throw err;
      }
      console.log(`patchModules: ${name} подменён`);
    } catch (err) {
      console.error(`patchModules: ошибка подмены ${name}: ${err.code || err.message}`);
    }
  }
}

module.exports={
  applyPatches
};
