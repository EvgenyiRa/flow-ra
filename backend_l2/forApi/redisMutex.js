'use strict';
const crypto=require('crypto'),
      redis=require('../services/redis.js');

const releaseLockLua=`if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end`;

module.exports=(params)=>new Promise(async (resolve,reject) => {  
  //механизм блокировки одновременного изменения ключей
  try {
    if ((typeof params!=='object') || (params===null)) {
      reject('No valid params');
      return;
    }
    if (typeof params?.key!=='string') {
      reject('No valid key');
      return;
    }
    if (typeof params.exIn!=='number') {
        params.exIn=90;
    }
    if (typeof params?.delayIn!=='number') {
        params.delayIn=50;
    }
    if (typeof params?.maxCountI!=='number') {
        params.maxCountI=1000;
    }
    let tekCountI=0;
    const lockToken=crypto.randomBytes(16).toString('hex');
    const setResult=async ()=>{
      var result=true;
      try {
        if (typeof params?.typeVal==='string') {
          result={v:true};
          var keyVal=params.key+'val';
          result.e=await redis.client.exists(keyVal);
          if (result.e) {
            result.v=await redis.client.get(keyVal);
            if (params.typeVal==='number') {
              result.v=parseFloat(result.v);  
            }
            if (params.typeVal==='json') {
              result.v=JSON.parse(result.v);  
            }
          }
          var typeSetVal=typeof params?.setVal;
          if (typeSetVal!=='undefined') {
            if ((typeSetVal==='function') || (typeof params?.setVal?.then === 'function')) {
              result.n=await params.setVal(result);    
            }
            else {
              result.n=params.setVal;  
            }
            await redis.client.set(keyVal,String(result.n),{EX : (typeof params?.valEx==='number')?params.valEx:240});
          }
        }        
      } catch (err) {
        console.log(err);
        result=false;        
      } finally {
        await redis.client.sendCommand(['EVAL',releaseLockLua,'1',params.key,lockToken]).catch(()=>{});
      }
      return result;
    }
    let blockPr=await redis.client.sendCommand(['SET', params.key, lockToken, 'NX','EX', String(params.exIn)]);
    const setBlockPrR=()=>{
      setTimeout(async () => {
        try {
          blockPr=await redis.client.sendCommand(['SET', params.key, lockToken, 'NX','EX', String(params.exIn)]);
          if (blockPr==='OK') {
            //console.log(tekCountI);
            resolve(await setResult());
          }
          else {
            ++tekCountI;
            if (tekCountI>params.maxCountI) {
              console.log('Превышено максимальное кол-во циклов ожидания блокировки ключа для '+params.key);
              resolve(false);
            }
            else {
              setBlockPrR();  
            }
          }
        } catch (err) {
          console.log(`Ошибка блокировки ключа ${params.key}`);
          console.error(err);
          resolve(false);
        }  
      }, params.delayIn);
    }
    if (blockPr!=='OK') {
      setBlockPrR();    
    }
    else {
      resolve(await setResult());
    }
  } catch (err) {
    console.log(`Ошибка блокировки ключа ${params?.key}`);
    console.error(err);
    resolve(false);
  }
});