'use strict';

module.exports=($request,$massIns)=>{
    if (typeof $request!=='object') {
        throw 'Не передан объект параметров для проверки'
    }
    if (typeof $massIns!=='object') {
        throw 'Не передан объект проверок'
    }
    var $res={
        prOk:true,
        err:{},
        val:{}
    };
    try {
        for (var $key in $massIns) {
            var $value=$massIns[$key],
                $txt;            
            $res['val'][$key]=((typeof $request[$key]!=='undefined') && ($request[$key]!==null))?$request[$key]:undefined;
            var $valueType=typeof $res['val'][$key];
            var $valueMissing=false;
            if (typeof $value['valueMissing']==='boolean') {
                $valueMissing=$value['valueMissing'];
            }    
            if ($valueMissing) {
                $txt=`Поле ${$key} обязательно к заполнению`;
                if ($res['val'][$key]===undefined) {
                    $res['err'][$key]=$txt;
                }
                else if ((!Array.isArray($res['val'][$key])) && ($valueType!=='boolean')) {
                    $res['val'][$key]=String($res['val'][$key]).trim();                
                    if ($res['val'][$key]==='') {
                        $res['err'][$key]=$txt;
                    }
                }
            }
            else if ($res['val'][$key]!==undefined) {
                $res['val'][$key]=String($res['val'][$key]).trim();     
            }
            if ((!$res['err'].hasOwnProperty($key)) && ($res['val'][$key]!==undefined) && ($res['val'][$key]!=='')) {
                const $typesValid={
                    'string':true,
                    'number':true,
                    'email':true,
                    'date':true,
                    'datetime':true,
                    'phone':true,
                    'enum':true,
                    'array':true,
                    'boolean':true
                };
                if (($value.hasOwnProperty('typeMismatch')) && ($typesValid.hasOwnProperty($value['typeMismatch']))) {
                    function checkEmail(val) {
                        var re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.){1,3}(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
                        return re.test(val.trim());
                    }
                    function roundToDecimal(num, decimalPlaces) {
                        var factor = Math.pow(10, decimalPlaces);
                        return Math.round(num * factor) / factor;
                    }
                    function checkDateFromString(dateStr) {
                        // Проверяем формат строки с помощью регулярного выражения
                        const patternDate = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
                        if (!patternDate.test(dateStr)) {
                            return false; // Неправильный формат
                        }
                    
                        // Извлекаем год, месяц и день
                        const [, yearStr, monthStr, dayStr] = patternDate.exec(dateStr);
                        const year = parseInt(yearStr, 10);
                        const month = parseInt(monthStr, 10);
                        const day = parseInt(dayStr, 10);
                    
                        // Проверяем валидность даты
                        if (month < 1 || month > 12 || day < 1 || year < 1 || year > 32767) {
                            return false;
                        }
                    
                        const date = new Date(year, month - 1, day);
                        return (
                            date.getFullYear() === year &&
                            date.getMonth() === month - 1 &&
                            date.getDate() === day
                        );
                    }
                    function checkDateTimeLocal(datetimeStr) {
                        // Проверяем формат строки (YYYY-MM-DDTHH:mm)
                        const pattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
                        if (!pattern.test(datetimeStr)) {
                            return false; // Неправильный формат
                        }
                    
                        // Разбираем компоненты
                        const [, yearStr, monthStr, dayStr, hourStr, minuteStr] = pattern.exec(datetimeStr);
                        const year = parseInt(yearStr, 10);
                        const month = parseInt(monthStr, 10);
                        const day = parseInt(dayStr, 10);
                        const hour = parseInt(hourStr, 10);
                        const minute = parseInt(minuteStr, 10);
                    
                        // Проверяем валидность даты (как в checkdate)
                        if (month < 1 || month > 12 || day < 1 || year < 1 || year > 32767) {
                            return false;
                        }
                    
                        // Проверяем валидность времени (часы: 0-23, минуты: 0-59)
                        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
                            return false;
                        }
                    
                        // Проверяем, что дата корректна (например, 31.04 -> invalid)
                        const date = new Date(year, month - 1, day, hour, minute);
                        return (
                            date.getFullYear() === year &&
                            date.getMonth() === month - 1 &&
                            date.getDate() === day &&
                            date.getHours() === hour &&
                            date.getMinutes() === minute
                        );
                    }
                    $txt=`Значение в поле ${$key} не соответствует указанному типу - `+$value['typeMismatch'];
                    if ($value['typeMismatch']==='number') {
                        if (!(/^[+-]?\d+(\.\d+)?$/.test($res['val'][$key]))) {
                            $res['err'][$key]=$txt;
                        }
                        else {                            
                            if ($value.hasOwnProperty('precision')) {                           
                                $res['val'][$key]=roundToDecimal(parseFloat($res['val'][$key]),$value['precision']);
                            }
                            else {
                                $res['val'][$key]=parseInt($res['val'][$key]);    
                            }
                        }
                    }
                    else if (($value['typeMismatch']==='email') &&  (!checkEmail($res['val'][$key]))) {
                        $res['err'][$key]=$txt;
                    }
                    else if (($value['typeMismatch']==='date') && (!checkDateFromString($res['val'][$key]))) {
                        $res['err'][$key]=$txt;
                    }
                    else if (($value['typeMismatch']==='datetime') && (!checkDateTimeLocal($res['val'][$key]))) {
                        $res['err'][$key] = $txt;
                    }
                    else if ($value['typeMismatch']==='phone') {
                        var $patternPhoneNumber = /^8\d{10}$/;
                        if (!$patternPhoneNumber.test($res['val'][$key])) {
                            $res['err'][$key]=$txt;
                        }
                    }
                    else if ($value['typeMismatch']==='enum') {
                        if (!$value.hasOwnProperty('array')) {
                            $res['err'][$key] = 'Не задан обязательный атрибут "array" со списком допустимых значений';    
                        }
                        else {
                            var $typeMass=typeof $value['array'][0];
                            if ($typeMass==='number') {                                
                                $res['val'][$key]=parseFloat($res['val'][$key]);
                            }
                            if ($value['array'].indexOf($res['val'][$key])===-1) {
                                $res['err'][$key] = `Значение "${$res['val'][$key]}" не соответствует списку допустимых - ${$value['array'].join('; ')}`;
                            }
                        }                        
                    }
                    else if ($value['typeMismatch']==='array') {
                        if (!$value.hasOwnProperty('patternMismatch')) {
                            $res['err'][$key] = 'Не задан обязательный атрибут "patternMismatch" в качестве шаблона проверки для типа "array"';    
                        }
                        else if (!Array.isArray($res['val'][$key])) {
                            $res['err'][$key]=$txt;
                        }
                        else {
                            for (var $value2 of $res['val'][$key]) {                            
                                if (!$value['patternMismatch'].test($value2)) {
                                    $txt=`Значение "${$value2}" не соответствует шаблону - ${$value['patternMismatch']}`;
                                    if ($value.hasOwnProperty('patternMismatchTxt')) {
                                        //$txt=str_replace('$$', $value2, $value['patternMismatchTxt']);
                                        $txt=$value2.replace(/\$\$/g, $value['patternMismatchTxt'])                                            
                                    }
                                    $res['err'][$key] = $txt;
                                    break;
                                }
                                if (($value.hasOwnProperty('func')) && (!$value.func($value2))) {
                                    $txt=`Значение "${$value2}" не соответствует проверочной функции}`;
                                    $res['err'][$key] = $txt;
                                    break;
                                }
                            }                                 
                        }    
                    }
                    else if ($value['typeMismatch']==='boolean') {
                        if (typeof $res['val'][$key]!=='boolean') {
                            $res['err'][$key]=$txt;
                        }
                    }                            
                    if (($value['typeMismatch']!=='array') && ($value.hasOwnProperty('patternMismatch'))) {
                        var $prBool=false;
                        if (($value.hasOwnProperty('patternMismatchBool')) && ($value['patternMismatchBool']===true)) {
                            $prBool=true;
                        }
                        if (!$prBool) {
                            let pattern = null;
                            if (typeof $value['patternMismatch'] === 'function') {
                              pattern=$value['patternMismatch']($request.type);
                            }
                            else {
                              pattern=$value['patternMismatch'];  
                            }
                            if (!pattern.test($res['val'][$key])) {
                                $txt=`Не соответствует шаблону - ${pattern}`;
                                if ($value.hasOwnProperty('patternMismatchTxt')) {
                                    $txt=$value['patternMismatchTxt'];    
                                }
                                $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;
                            }
                        }
                        else {
                            if ($value['patternMismatch'].test($res['val'][$key])) {
                                $txt=`Не соответствует шаблону - ${$value['patternMismatch']}`;
                                if ($value.hasOwnProperty('patternMismatchTxt')) {
                                    $txt=$value['patternMismatchTxt'];    
                                }
                                $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;
                            }    
                        }
                    }
                    if ($value['typeMismatch']==='string') {                        
                        if (typeof $res['val'][$key]!=='string') {
                            $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;
                        }    
                        else if (($value.hasOwnProperty('tooLong')) && ($res['val'][$key].length>$value['tooLong'])) {
                            $txt='Значение превышает максимальную длину - '+$value['tooLong'];
                            $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;
                        }
                        else if (($value.hasOwnProperty('tooShort')) && ($res['val'][$key].length<$value['tooShort'])) {
                            $txt='Значение короче минимальной длины - '+$value['tooShort'];
                            $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;    
                        }
                        if (($value.hasOwnProperty('substr')) && (!$res['err'].hasOwnProperty($key))) {
                            $res['val'][$key]=$res['val'][$key].substring($value['substr'][0],$value['substr'][1]);
                        }
                        if (($value.hasOwnProperty('func')) && (!$value.func($res['val'][$key]))) {
                            $txt='Значение не прошло проверку функцией';
                            $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;
                        }
                    }
                    if ($value['typeMismatch']==='number') {
                        if (($value.hasOwnProperty('rangeUnderflow')) && ($res['val'][$key]<$value['rangeUnderflow'])) {
                            $txt='Значение меньше минимального - '+$value['rangeUnderflow'];
                            $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;    
                        }
                        else if (($value.hasOwnProperty('rangeOverflow')) && ($res['val'][$key]>$value['rangeOverflow'])) {
                            $txt='Значение превышает максимальное - '+$value['rangeOverflow'];
                            $res['err'][$key] = ($res['err'].hasOwnProperty($key))?$res['err'][$key]+'; '+$txt:$txt;    
                        }
                    }                        
                }
                else {
                    $res['err'][$key]='Не задан тип переменной';    
                }    
            }
        }
        if (Object.keys($res['err']).length>0) {
            $res['prOk']=false;    
        }
    } catch (err) {
        console.log(err);        
        $res['prOk']=false;
        let errText='При выполнении произошла ошибка';
        if (typeof err['message']==='string') {
            errText=err.message;
        }
        $res['err']['catch']=errText;
    }
    return $res;
}