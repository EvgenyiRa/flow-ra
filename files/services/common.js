const fs=require('fs'),
      path=require('path'),
      webServer=require('../config/web-server.js');

//абсолютный путь в хранилище (path_files_server) по относительному пути от вызывающего сервиса.
//Выход за каталог хранилища ("../", нулевой байт) - null: вызывающие сервисы строят пути из данных пользователей,
//и файловый сервер - последняя граница (иначе чтение/запись/удаление любых файлов контейнера).
//Ведущие "/" отбрасываются, как и раньше (путь всегда считался от корня хранилища).
//allowRoot - разрешить сам каталог хранилища (чтение списка файлов)
function resolveInStorage(relPath,allowRoot) {
  if ((typeof relPath!=='string') || (relPath.indexOf('\0')>-1)) {
    return null;
  }
  const base=path.resolve(webServer.path_files_server),
        full=path.resolve(base,relPath.replace(/^[\\/]+/,''));
  if (full.startsWith(base+path.sep)) {
    return full;
  }
  return ((allowRoot===true) && (full===base))?full:null;
}
module.exports.resolveInStorage = resolveInStorage;

//путь pathIn лежит внутри каталога dir (имена файлов из архивов: "zip slip")
function isInsideDir(dir,pathIn) {
  return path.resolve(pathIn).startsWith(path.resolve(dir)+path.sep);
}
module.exports.isInsideDir = isInsideDir;

function getFiles (dir, files_){
  files_ = files_ || [];
  var files = fs.readdirSync(dir);
  for (var i in files) {
    var name = dir + path.sep + files[i];
    if (fs.statSync(name).isDirectory()) {
      getFiles(name, files_);
    }
    else {
      files_.push(path.normalize(name));
    }
  }
  return files_;
};
module.exports.getFiles = getFiles;

function getFolders (dir, folders_){
  folders_ = folders_ || [];
  var files = fs.readdirSync(dir);
  for (var i in files) {
    var name = dir + path.sep + files[i];
    if (fs.statSync(name).isDirectory()) {
      folders_.push(path.normalize(name));
      getFolders(name, folders_);
    }
  }
  return folders_;
};
module.exports.getFolders = getFolders;

function deleteFolderRecursive(directoryPath) {
  if (fs.existsSync(directoryPath)) {
    fs.readdirSync(directoryPath).forEach((file, index) => {
      const curPath = path.join(directoryPath, file);
      if (fs.lstatSync(curPath).isDirectory()) {
       // recurse
        deleteFolderRecursive(curPath);
      } else {
        // delete file
        fs.unlinkSync(curPath);
      }
    });
    fs.rmdirSync(directoryPath);
  }
};
module.exports.deleteFolderRecursive = deleteFolderRecursive;
