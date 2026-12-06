import {langs,useLang} from '../i18n.js';

//переключатель языка интерфейса (страница входа, настройки); onSelect(lang) - выбор другого языка
function LangSelect({className,onSelect,title}) {
  const lang=useLang((state)=>state.lang);
  return (
    <div className={`lang-select ${className || ''}`} role="group" aria-label={title} title={title}>
      {langs.map((el)=>(
        <button
          key={el.id}
          type="button"
          lang={el.id}
          className={(el.id===lang)?'active':''}
          aria-pressed={el.id===lang}
          title={el.label}
          onClick={()=>{
            if (el.id!==lang) {
              onSelect(el.id);
            }
          }}
        >
          {el.short}
        </button>
      ))}
    </div>
  );
}

export default LangSelect;
