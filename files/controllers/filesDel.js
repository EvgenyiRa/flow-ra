const fs=require('fs'),
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
    //console.log('req.body',req.body);
    if (!!req.body.path) {
        try {
          const delOne=(pathNormal)=>{
            //путь вне хранилища (см. resolveInStorage) - не удаляем
            if (pathNormal===null) {
              return false;
            }
            try {  
              fs.unlinkSync(pathNormal);
              return true;
            } catch (err) {
              if (err.code==='ENOENT') {
                return false;
              }
              throw err;
            }
          }
          var isOk=true;            
          if (Array.isArray(req.body.path)) {
            for (const element of req.body.path) {
              const pathNormal=resolveInStorage(element);
              let resDel=delOne(pathNormal);
              if (!resDel) {
                if (isOk===true) {
                  isOk=[];
                }
                isOk.push(element);
              }
            }
          }
          else if (typeof req.body.path==='string') {
            const pathNormal=resolveInStorage(req.body.path);
            isOk=delOne(pathNormal);
            if (!isOk) {
              isOk=[req.body.path];
            }             
          }
          else {
            return res.status(400).json({ message: 'no path' });  
          }
          if (isOk===true) {          
            return res.status(200).json({ result: 'ok' });
          }
          else {
            return res.status(200).json({ message: 'Ошибка: файл(-ы) не найден(-ы)',code:-7,files: isOk });
          }
        } catch (err) {
          console.log(`Error filesDel`,err);
          return res.status(500).end();
        }
    }
    else {
        return res.status(200).json({ message: 'Ошибка: некорректные параметры запроса' });
    }
}

module.exports.post = post;
