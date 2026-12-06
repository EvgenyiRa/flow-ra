const fs=require('fs'),
      path=require('path');

//подмена файлов пакетов в node_modules исправленными версиями из files_for_node_modules
//(exceljs - исправление ошибок worksheet.js)
const pathRoot=path.dirname(__dirname);
const patches=[
  {
    from:path.join(pathRoot,'files_for_node_modules','worksheet.js'),
    to:path.join(pathRoot,'node_modules','exceljs','lib','doc','worksheet.js')
  }
];

//применить подмены; вызывать в главном процессе до запуска воркеров (воркеры загружают exceljs при старте).
//Файл, уже совпадающий с исправленным, не перезаписывается; запись атомарная (временный файл + rename),
//поэтому процесс, читающий модуль в этот момент, не увидит наполовину записанный файл
function applyPatches() {
  for (const patch of patches) {
    if (!fs.existsSync(patch.from)) {
      continue;
    }
    const content=fs.readFileSync(patch.from);
    if ((fs.existsSync(patch.to)) && (fs.readFileSync(patch.to).equals(content))) {
      continue;
    }
    const tmp=`${patch.to}.tmp-${process.pid}`;
    fs.writeFileSync(tmp,content);
    fs.renameSync(tmp,patch.to);
    console.log(`Patched ${path.relative(pathRoot,patch.to)}`);
  }
}

module.exports.applyPatches=applyPatches;
