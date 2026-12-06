'use strict';
const bcrypt = require('bcryptjs');

//проверка пароля по хэшу bcrypt: соль берётся из самого хэша - подходят и новые (случайная соль, getHashPwd),
//и старые хэши с солями из configs/salts.js. Сравнение - одно вычисление bcrypt (а не до 5 по каждой соли)
module.exports=(pwd,pwdHash)=>{
  var res=false;
  try {
    if ((typeof pwd==='string') && (typeof pwdHash==='string')) {
      res=bcrypt.compareSync(pwd, pwdHash);
    }
  } catch (err) {
    console.log(err);
  }
  return res;
}
