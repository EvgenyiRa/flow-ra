const fs=require('fs'),
      path=require('path'),
      webServer=require('../config/web-server.js');

//Автоудаление файлов, загруженных пользователями в чаты через backend_l1 (controllers/filesSet.js),
//старше webServer.user_files_ttl_days. Путь такого файла: <первые 2 цифры id группы>/<id группы>/<v|a|o>/<ключ>.
//Возраст - по mtime (файл пишется один раз при загрузке, идущая загрузка обновляет mtime).
//Фото пользователей и групп (userphoto/, groupphoto/) и прочее содержимое хранилища не трогаем.
//Каталоги не удаляем: иначе гонка с загрузкой в воркере (mkdir → удаление каталога → запись файла).
//Запускается только в главном процессе кластера (index.js): один обход хранилища на все воркеры.

const DAY_MS=24*60*60*1000,
      //первый обход - через минуту после старта, дальше раз в час
      FIRST_RUN_DELAY_MS=60*1000,
      INTERVAL_MS=60*60*1000,
      reBlock=/^[1-9]\d?$/,
      reGroup=/^[1-9]\d*$/,
      types=new Set(['v','a','o']),
      //ключ файла - в формате загрузки (filesSet) и выдачи (filesGet) backend_l1
      reFileKey=/^[0-9a-f]{8,64}$/;

let timer=null,
    started=false,
    stopping=false,
    running=false;

//имена подкаталогов dir, проходящих check (символьные ссылки не обходим)
async function subDirs(dir,check) {
  try {
    const entries=await fs.promises.readdir(dir,{withFileTypes:true});
    return entries.filter((el)=>(el.isDirectory()) && (check(el.name))).map((el)=>el.name);
  } catch (err) {
    if (err.code!=='ENOENT') {
      console.error(`User files cleanup: readdir ${dir}`,err);
    }
    return [];
  }
}

//удаление устаревших файлов в каталоге типа (v|a|o) одной группы; каталог может быть большим - читаем потоком
async function cleanTypeDir(dir,expireBefore,stat) {
  try {
    const dh=await fs.promises.opendir(dir);
    for await (const el of dh) {
      if (stopping) {
        break;
      }
      if (!reFileKey.test(el.name)) {
        continue;
      }
      const full=path.join(dir,el.name);
      try {
        const st=await fs.promises.lstat(full);
        if ((st.isFile()) && (st.mtimeMs<expireBefore)) {
          await fs.promises.unlink(full);
          stat.deleted++;
          stat.bytes+=st.size;
        }
      } catch (err) {
        //файл мог удалить backend_l1 (filesDel) между чтением каталога и удалением
        if (err.code!=='ENOENT') {
          stat.errors++;
          console.error(`User files cleanup: ${full}`,err);
        }
      }
    }
  } catch (err) {
    if (err.code!=='ENOENT') {
      stat.errors++;
      console.error(`User files cleanup: opendir ${dir}`,err);
    }
  }
}

//один обход хранилища
async function runOnce() {
  if (running) {
    return;
  }
  running=true;
  const ttlDays=webServer.user_files_ttl_days,
        startTime=Date.now(),
        expireBefore=startTime-ttlDays*DAY_MS,
        stat={deleted:0,bytes:0,errors:0},
        base=path.resolve(webServer.path_files_server);
  try {
    for (const block of await subDirs(base,(name)=>reBlock.test(name))) {
      const blockDir=path.join(base,block);
      //каталог группы начинается с цифр блока (filesSet: String(groupId).substring(0,2))
      for (const group of await subDirs(blockDir,(name)=>(reGroup.test(name)) && (name.substring(0,2)===block))) {
        const groupDir=path.join(blockDir,group);
        for (const type of await subDirs(groupDir,(name)=>types.has(name))) {
          if (stopping) {
            return;
          }
          await cleanTypeDir(path.join(groupDir,type),expireBefore,stat);
        }
      }
    }
  } finally {
    running=false;
    if ((stat.deleted>0) || (stat.errors>0)) {
      console.log(`User files cleanup: deleted ${stat.deleted} file(s) older than ${ttlDays} day(s)`
        +` (${(stat.bytes/1048576).toFixed(1)} MB), errors ${stat.errors}, ${Date.now()-startTime} ms`);
    }
  }
}
module.exports.runOnce = runOnce;

function schedule(delay) {
  timer=setTimeout(()=>{
    timer=null;
    runOnce()
      .catch((err)=>{
        console.error('User files cleanup failed',err);
      })
      .finally(()=>{
        if (!stopping) {
          schedule(INTERVAL_MS);
        }
      });
  },delay);
}

function start() {
  const ttlDays=webServer.user_files_ttl_days;
  if (!(ttlDays>0)) {
    console.log('User files cleanup disabled (USER_FILES_TTL_DAYS=0)');
    return;
  }
  if (started) {
    return;
  }
  started=true;
  stopping=false;
  console.log(`User files cleanup: files older than ${ttlDays} day(s), check every ${INTERVAL_MS/60000} min`);
  schedule(FIRST_RUN_DELAY_MS);
}
module.exports.start = start;

//остановка: таймер снимается, идущий обход прерывается на следующем файле
function stop() {
  stopping=true;
  started=false;
  if (timer!==null) {
    clearTimeout(timer);
    timer=null;
  }
}
module.exports.stop = stop;
