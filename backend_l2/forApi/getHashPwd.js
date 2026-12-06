'use strict';
const bcrypt = require('bcryptjs'),
      saltRounds=10;

//хэш пароля bcrypt со случайной солью (соль хранится в самом хэше).
//Раньше соль бралась из 5 общих для всех констант configs/salts.js (они в репозитории): одинаковые пароли давали
//одинаковые хэши, и подбор по словарю шёл сразу по всем пользователям. Старые хэши проверяет checkPwd (compareSync)
module.exports=(val)=>{
    return {hash:bcrypt.hashSync(val, saltRounds)};
}
