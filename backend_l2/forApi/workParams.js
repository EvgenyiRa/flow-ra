'use strict';
const checkParams=require('./checkParams'),
      {getLangRules}=require('./langRules.js');

//поля, символы которых зависят от языка интерфейса (forApi/langRules.js): шаблон и длина
const langFields=['fio','groupName','groupDesc'];

const validParams={
    typeAction:{
        valueMissing:true,
        typeMismatch:'enum',
        array:['add','edit']                
    },
    user_id:{
        valueMissing:true,
        typeMismatch:'number',
        rangeUnderflow:1,
        rangeOverflow:99999999999999999,  
    }, 
    //шаблон и длина fio, groupName, groupDesc - по языку интерфейса (langFields, forApi/langRules.js)
    fio:{
        valueMissing:true,
        typeMismatch:'string'
    },
    login:{
        valueMissing:true,
        typeMismatch:'string',
        patternMismatch:/^[a-zA-Z0-9_.-]+$/,
        tooShort:6,
        tooLong:100
    },
    phone:{
        typeMismatch:'phone',
        tooLong:11,
        tooShort:11
    },
    code:{
        valueMissing:true,
        typeMismatch:'string',
        patternMismatch:/^[0-9a-fA-F]{6}$/,
        tooLong:6,
        tooShort:6   
    },
    codeEmail:{
        valueMissing:true,
        typeMismatch:'string',
        patternMismatch:/^[0-9a-f]{64}$/,
        tooLong:64,
        tooShort:64   
    },
    login2:{
        valueMissing:true,
        typeMismatch:'string',
        patternMismatch:/^[a-zA-Z0-9_.-]+$/,
        tooShort:6,
        tooLong:100
    },
    password:{
        typeMismatch:'string',
        tooLong:32,
        tooShort:8,
        patternMismatch:/^(?=.*[A-Z])(?=.*\d)(?=.*[!\)\(@#$%^\-*_+=.,:;?])[A-Za-z\d!\)\(@#$%^\-*_+=.,:;?]{8,32}$/    
    },
    email:{
        valueMissing:true,
        typeMismatch:'email'  
    },
    status:{
        valueMissing:true,
        typeMismatch:'enum',
        array:[1,4,5] 
    },
    birthday:{
        typeMismatch:'date'
    },
    sex:{
        typeMismatch:'enum',
        array:[-1,1,2,3]                       
    },
    groupType:{
        typeMismatch:'enum',
        array:[2,3]
    },
    groupId:{
        valueMissing:true,
        typeMismatch:'number',
        rangeUnderflow:1,
        rangeOverflow:99999999999999999,  
    },
    groupName:{
        valueMissing:true,
        typeMismatch:'string'
    },
    groupSysname:{
        valueMissing:true,
        typeMismatch:'string',
        patternMismatch:/^[A-Za-z0-9_-]{2,100}$/,
        tooShort:2,
        tooLong:100                     
    },
    groupDesc:{
        typeMismatch:'string'
    },
    groupIsPublicPrivate:{
        typeMismatch:'enum',
        array:[0,1]
    }    
};
validParams.password2={...validParams.password};

module.exports={
    check:checkParams,
    existParam:(key)=>{
        return validParams.hasOwnProperty(key);
    },
    //lang - язык интерфейса пользователя: для langFields шаблон и длина - из forApi/langRules.js (нет/неизвестный - ru)
    getParamsCheck:(keys,lang)=>{               
        var res={};
        const rules=getLangRules(lang);
        const applyLang=(key,obj)=>{
            if ((langFields.includes(key)) && (rules[key])) {
                obj.patternMismatch=rules[key].pattern;
                obj.tooShort=rules[key].min;
                obj.tooLong=rules[key].max;
            }
            return obj;
        }
        const cloneParams=(key)=>{
            const newV={...validParams[key]};
            for (const key2 in newV) {
                //явно создаем новые объекты чтобы нечаяно не поменяли исходные
                if (Array.isArray(newV[key2])) {
                    newV[key2]=[...newV[key2]];    
                }
                else if ((typeof newV[key2]==='object') && (newV[key2]!==null) && (!(newV[key2] instanceof RegExp))) {
                    newV[key2]={...newV[key2]};    
                }
            }
            return applyLang(key,newV);
        }
        if (Array.isArray(keys)) {
            for (const key of keys) {
                res[key]=cloneParams(key);
            }
        }
        else if (typeof keys==='string') {
            return cloneParams(keys);  
        }
        else {
            for (const key in validParams) {
                res[key]=cloneParams(key);
            }    
        }
        return res;
    }
}