module.exports.getIpsByDns=async (configs,prLogResolve4)=> {
  try {
    if (typeof prLogResolve4==='undefined') {
        prLogResolve4=false;
    }
    const nslookupMode=(+configs.nslookupMode===1);
    if ((nslookupMode) & (typeof configs['l1Address']==='string')) {
      const { Resolver } = require('node:dns').promises,
            resolver = new Resolver();
      configs.webServerIp=await resolver.resolve4(configs.l1Address);
      if (prLogResolve4) {
        console.log('configs.webServerIp for resolve4',configs.webServerIp);
      }
    }
    else if (nslookupMode) {
      console.error(`Неправильный файл конфигурации для ключа l1Address ${configs.l1Address}`);
      process.exit(1);
    }
    else {
      if (typeof configs.webServerIp==='string') {
          configs.webServerIp=configs.webServerIp.split(',');
      }
    }
    if (!Array.isArray(configs.webServerIp)) {
        console.error(`Неправильный файл конфигурации для ключа webServerIp ${configs.webServerIp}`);
        process.exit(1);
    }
    else {
      configs.webServerHost=[];
      for (ipOne of configs.webServerIp) {
        configs.webServerHost.push(`ws://${ipOne}:${configs.webServerPort}`)
      }
    }
    if (configs.webServerHost.length===0) {
      console.error(`Не удалось создать строки подключения для ${configs.webServerIp}`);
      process.exit(1);
    }
    return true;
  } catch (err) {
    console.error('Ошибка создания строк подключения',err);
    process.exit(1);
    return false;
  }
}
