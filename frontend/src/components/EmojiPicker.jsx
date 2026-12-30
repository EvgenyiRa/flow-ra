import React from "react";
import Modal from 'react-bootstrap/Modal';
import {modalExitProps} from './modalExitGuard.js';
import MultiselectBoot from './MultiselectBoot';
import BootstrapInput from './BootstrapInput';
import {tx,getLang} from '../i18n.js';

//название эмодзи на языке интерфейса (name_<язык>; нет такого поля - английское)
const emojiName=(v)=>(v[`name_${getLang()}`] || v.name_en);
//языки названий в данных - для поиска (ищем по всем)
const emojiNameLangs=['ru','en','zh'];

class EmojiPicker extends React.Component {
  constructor(props) {
    super(props);   
    this.handleShow = this.handleShow.bind(this);
    this.handleHide = this.handleHide.bind(this);
    // Список групп эмодзи: каждая группа имеет название и массив items
    // В items для каждого эмодзи указываем:
    //   - code: сам юникод-символ (HTML-символ)
    //   - name_ru, name_en, name_zh: названия на языках интерфейса (новый язык - поле name_<язык>)
    this.emojiGroups = {
      smileys:{
        name_en: "Smileys", 
        name_ru: "Смайлики",
        values:{  
          grinning: {
            code: "&#128512;", 
            name_en: "Grinning Face", 
            name_ru: "Улыбающееся лицо",
            name_zh: "嘿嘿"
          },
          smiley: {
            code: "&#128515;", 
            name_en: "Smiling Face with Open Mouth", 
            name_ru: "Улыбающееся лицо с открытым ртом",
            name_zh: "哈哈"
          },
          smile: {
            code: "&#128516;", 
            name_en: "Smiling Face with Open Mouth and Smiling Eyes", 
            name_ru: "Улыбающееся лицо с прищуренными глазами",
            name_zh: "大笑"
          },
          grin: {
            code: "&#128513;", 
            name_en: "Beaming Face with Smiling Eyes", 
            name_ru: "Широкая улыбка с прищуренными глазами",
            name_zh: "嘻嘻"
          },
          laughing: {
            code: "&#128518;", 
            name_en: "Grinning Squinting Face", 
            name_ru: "Хохочущее лицо с зажмуренными глазами",
            name_zh: "斜眼笑"
          },
          sweat_smile: {
            code: "&#128517;", 
            name_en: "Grinning Face with Sweat", 
            name_ru: "Улыбающееся лицо с капелькой пота",
            name_zh: "苦笑"
          },
          rofl: {
            code: "&#129315;", 
            name_en: "Rolling on the Floor Laughing", 
            name_ru: "Кататься по полу от смеха",
            name_zh: "笑得满地打滚"
          },
          joy: {
            code: "&#128514;", 
            name_en: "Face with Tears of Joy", 
            name_ru: "Лицо со слезами радости",
            name_zh: "笑哭了"
          },
          slightly_smiling_face: {
            code: "&#128578;",
            name_en: "Slightly Smiling Face",
            name_ru: "Слегка улыбающееся лицо",
            name_zh: "呵呵"
          },
          upside_down_face: {
            code: "&#128579;",
            name_en: "Upside-Down Face",
            name_ru: "Перевёрнутое лицо",
            name_zh: "倒脸"
          },
          wink: {
            code: "&#128521;",
            name_en: "Winking Face",
            name_ru: "Подмигивающее лицо",
            name_zh: "眨眼"
          },
          blush: {
            code: "&#128522;",
            name_en: "Smiling Face with Smiling Eyes",
            name_ru: "Улыбающееся лицо с добрыми глазами",
            name_zh: "羞涩微笑"
          },
          innocent: {
            code: "&#128519;",
            name_en: "Smiling Face with Halo",
            name_ru: "Улыбающееся лицо с нимбом",
            name_zh: "微笑天使"
          },
          smiling_face_with_3_hearts: {
            code: "&#129392;",
            name_en: "Smiling Face with Hearts",
            name_ru: "Улыбающееся лицо с сердечками",
            name_zh: "喜笑颜开"
          },
          heart_eyes: {
            code: "&#128525;",
            name_en: "Smiling Face with Heart-Eyes",
            name_ru: "Влюблённое лицо",
            name_zh: "花痴"
          },
          star_struck: {
            code: "&#129321;",
            name_en: "Star-Struck",
            name_ru: "Лицо с сияющими звёздами в глазах",
            name_zh: "好崇拜哦"
          },
          kissing_heart: {
            code: "&#128536;",
            name_en: "Face Blowing a Kiss",
            name_ru: "Отправляющее поцелуй лицо",
            name_zh: "飞吻"
          },
          kissing: {
            code: "&#128535;",
            name_en: "Kissing Face",
            name_ru: "Целующее лицо",
            name_zh: "亲亲"
          },
          relaxed: {
            code: "&#9786;",
            name_en: "Smiling Face (legacy)",
            name_ru: "Улыбающееся лицо (классическое)",
            name_zh: "微笑（经典）"
          },
          kissing_closed_eyes: {
            code: "&#128538;",
            name_en: "Kissing Face with Closed Eyes",
            name_ru: "Целующее лицо с закрытыми глазами",
            name_zh: "羞涩亲亲"
          },
          kissing_smiling_eyes: {
            code: "&#128537;",
            name_en: "Kissing Face with Smiling Eyes",
            name_ru: "Целующее лицо с прищуренными глазами",
            name_zh: "微笑亲亲"
          },
          yum: {
            code: "&#128523;",
            name_en: "Face Savoring Food",
            name_ru: "Лицо, смакующее еду",
            name_zh: "好吃"
          },
          stuck_out_tongue: {
            code: "&#128539;",
            name_en: "Face with Tongue",
            name_ru: "Лицо с высунутым языком",
            name_zh: "吐舌"
          },
          stuck_out_tongue_winking_eye: {
            code: "&#128540;",
            name_en: "Winking Face with Tongue",
            name_ru: "Подмигивающее лицо с высунутым языком",
            name_zh: "单眼吐舌"
          },
          zany_face: {
            code: "&#129322;",
            name_en: "Zany Face",
            name_ru: "Чокнутое лицо",
            name_zh: "滑稽"
          },
          stuck_out_tongue_closed_eyes: {
            code: "&#128541;",
            name_en: "Squinting Face with Tongue",
            name_ru: "Лицо с высунутым языком и зажмуренными глазами",
            name_zh: "眯眼吐舌"
          },
          money_mouth_face: {
            code: "&#129297;",
            name_en: "Money-Mouth Face",
            name_ru: "Лицо с деньгами во рту",
            name_zh: "发财"
          },
          hugs: {
            code: "&#129303;",
            name_en: "Hugging Face",
            name_ru: "Обнимающее лицо",
            name_zh: "抱抱"
          },
          hand_over_mouth: {
            code: "&#129325;",
            name_en: "Face with Hand Over Mouth",
            name_ru: "Лицо с рукой у рта (ух ты!)",
            name_zh: "不说"
          },
          shushing_face: {
            code: "&#129323;",
            name_en: "Shushing Face",
            name_ru: "Тсс! Лицо, призывающее к тишине",
            name_zh: "安静的脸"
          },
          thinking: {
            code: "&#129300;",
            name_en: "Thinking Face",
            name_ru: "Задумчивое лицо",
            name_zh: "想一想"
          },
          zipper_mouth_face: {
            code: "&#129296;",
            name_en: "Zipper-Mouth Face",
            name_ru: "Лицо с молнией вместо рта",
            name_zh: "闭嘴"
          },
          raised_eyebrow: {
            code: "&#129320;",
            name_en: "Face with Raised Eyebrow",
            name_ru: "Лицо с приподнятой бровью",
            name_zh: "挑眉"
          },
          neutral_face: {
            code: "&#128528;",
            name_en: "Neutral Face",
            name_ru: "Нейтральное лицо",
            name_zh: "冷漠"
          },
          expressionless: {
            code: "&#128529;",
            name_en: "Expressionless Face",
            name_ru: "Лицо без эмоций",
            name_zh: "无语"
          },
          no_mouth: {
            code: "&#128566;",
            name_en: "Face Without Mouth",
            name_ru: "Лицо без рта",
            name_zh: "沉默"
          },
          smirk: {
            code: "&#128527;",
            name_en: "Smirking Face",
            name_ru: "Ухмыляющееся лицо",
            name_zh: "得意"
          },
          unamused: {
            code: "&#128530;",
            name_en: "Unamused Face",
            name_ru: "Недовольное лицо",
            name_zh: "不高兴"
          },
          roll_eyes: {
            code: "&#128580;",
            name_en: "Face with Rolling Eyes",
            name_ru: "Закатывающее глаза лицо",
            name_zh: "翻白眼"
          },
          grimacing: {
            code: "&#128556;",
            name_en: "Grimacing Face",
            name_ru: "Лицо с оскалом (гримасой)",
            name_zh: "龇牙咧嘴"
          },
          lying_face: {
            code: "&#129317;",
            name_en: "Lying Face",
            name_ru: "Лицо-лжец (с длинным носом)",
            name_zh: "说谎"
          },
          relieved: {
            code: "&#128524;",
            name_en: "Relieved Face",
            name_ru: "Облегчённое лицо",
            name_zh: "松了口气"
          },
          pensive: {
            code: "&#128532;",
            name_en: "Pensive Face",
            name_ru: "Задумчивое/печальное лицо",
            name_zh: "沉思"
          },
          sleepy: {
            code: "&#128554;",
            name_en: "Sleepy Face",
            name_ru: "Сонное лицо",
            name_zh: "困"
          },
          drooling_face: {
            code: "&#129316;",
            name_en: "Drooling Face",
            name_ru: "Лицо, пускающее слюни",
            name_zh: "流口水"
          },
          sleeping: {
            code: "&#128564;",
            name_en: "Sleeping Face",
            name_ru: "Спящее лицо",
            name_zh: "睡着了"
          },
          mask: {
            code: "&#128567;",
            name_en: "Face with Medical Mask",
            name_ru: "Лицо в медицинской маске",
            name_zh: "感冒"
          },
          face_with_thermometer: {
            code: "&#129298;",
            name_en: "Face with Thermometer",
            name_ru: "Лицо с термометром",
            name_zh: "发烧"
          },
          face_with_head_bandage: {
            code: "&#129301;",
            name_en: "Face with Head-Bandage",
            name_ru: "Лицо с перевязанной головой",
            name_zh: "受伤"
          },
          nauseated_face: {
            code: "&#129314;",
            name_en: "Nauseated Face",
            name_ru: "Тошнотворное лицо",
            name_zh: "恶心"
          },
          vomiting_face: {
            code: "&#129326;",
            name_en: "Face Vomiting",
            name_ru: "Лицо, которое тошнит",
            name_zh: "呕吐"
          },
          sneezing_face: {
            code: "&#129319;",
            name_en: "Sneezing Face",
            name_ru: "Чихающее лицо",
            name_zh: "打喷嚏"
          },
          hot_face: {
            code: "&#129397;",
            name_en: "Hot Face",
            name_ru: "Раскалённое (жаркое) лицо",
            name_zh: "脸发烧"
          },
          cold_face: {
            code: "&#129398;",
            name_en: "Cold Face",
            name_ru: "Продрогшее (замёрзшее) лицо",
            name_zh: "冷脸"
          },
          woozy_face: {
            code: "&#129396;",
            name_en: "Woozy Face",
            name_ru: "Ошалевшее лицо (голова кружится)",
            name_zh: "头昏眼花"
          },
          dizzy_face: {
            code: "&#128565;",
            name_en: "Dizzy Face",
            name_ru: "Закружившееся лицо",
            name_zh: "晕头转向"
          },
          exploding_head: {
            code: "&#129327;",
            name_en: "Exploding Head",
            name_ru: "Взорвавшийся мозг (шок)",
            name_zh: "爆炸头"
          },
          cowboy_face: {
            code: "&#129312;",
            name_en: "Cowboy Hat Face",
            name_ru: "Лицо в ковбойской шляпе",
            name_zh: "牛仔帽脸"
          },
          partying_face: {
            code: "&#129395;",
            name_en: "Partying Face",
            name_ru: "Веселящееся лицо (с колпаком)",
            name_zh: "聚会笑脸"
          },
          sunglasses: {
            code: "&#128526;",
            name_en: "Smiling Face with Sunglasses",
            name_ru: "Лицо в солнцезащитных очках",
            name_zh: "墨镜笑脸"
          },
          nerd_face: {
            code: "&#129299;",
            name_en: "Nerd Face",
            name_ru: "Лицо ботаника (в очках)",
            name_zh: "书呆子脸"
          },
          monocle_face: {
            code: "&#129488;",
            name_en: "Face with Monocle",
            name_ru: "Лицо с моноклем",
            name_zh: "带单片眼镜的脸"
          },
          confused: {
            code: "&#128533;",
            name_en: "Confused Face",
            name_ru: "Смущённое лицо",
            name_zh: "困扰"
          },
          worried: {
            code: "&#128543;",
            name_en: "Worried Face",
            name_ru: "Взволнованное лицо",
            name_zh: "担心"
          },
          slightly_frowning_face: {
            code: "&#128577;",
            name_en: "Slightly Frowning Face",
            name_ru: "Немного хмурящееся лицо",
            name_zh: "微微不满"
          },
          frowning_face: {
            code: "&#9785;",
            name_en: "Frowning Face",
            name_ru: "Хмурое лицо",
            name_zh: "不满"
          },
          open_mouth: {
            code: "&#128558;",
            name_en: "Face with Open Mouth",
            name_ru: "Лицо с открытым ртом",
            name_zh: "吃惊"
          },
          hushed: {
            code: "&#128559;",
            name_en: "Hushed Face",
            name_ru: "Потрясённое (приглушённое) лицо",
            name_zh: "缄默"
          },
          astonished: {
            code: "&#128562;",
            name_en: "Astonished Face",
            name_ru: "Изумлённое лицо",
            name_zh: "震惊"
          },
          flushed: {
            code: "&#128563;",
            name_en: "Flushed Face",
            name_ru: "Смущённое покрасневшее лицо",
            name_zh: "脸红"
          },
          pleading_face: {
            code: "&#129402;",
            name_en: "Pleading Face",
            name_ru: "Умоляющее лицо",
            name_zh: "恳求的脸"
          },
          frowning: {
            code: "&#128550;",
            name_en: "Frowning Face with Open Mouth",
            name_ru: "Хмурящееся лицо с открытым ртом",
            name_zh: "啊"
          },
          anguished: {
            code: "&#128551;",
            name_en: "Anguished Face",
            name_ru: "Мучительное лицо",
            name_zh: "极度痛苦"
          },
          fearful: {
            code: "&#128552;",
            name_en: "Fearful Face",
            name_ru: "Испуганное лицо",
            name_zh: "害怕"
          },
          cold_sweat: {
            code: "&#128560;",
            name_en: "Anxious Face with Sweat",
            name_ru: "Лицо в холодном поту",
            name_zh: "冷汗"
          },
          disappointed_relieved: {
            code: "&#128549;",
            name_en: "Sad but Relieved Face",
            name_ru: "Грустное, но с облегчением",
            name_zh: "失望但如释重负"
          },
          cry: {
            code: "&#128546;",
            name_en: "Crying Face",
            name_ru: "Плачущее лицо",
            name_zh: "哭"
          },
          sob: {
            code: "&#128557;",
            name_en: "Loudly Crying Face",
            name_ru: "Рыдающее лицо",
            name_zh: "放声大哭"
          },
          scream: {
            code: "&#128561;",
            name_en: "Face Screaming in Fear",
            name_ru: "Лицо, кричащее от страха",
            name_zh: "吓死了"
          },
          confounded: {
            code: "&#128534;",
            name_en: "Confounded Face",
            name_ru: "Растерянное лицо",
            name_zh: "困惑"
          },
          persevere: {
            code: "&#128547;",
            name_en: "Persevering Face",
            name_ru: "Упорное страдающее лицо",
            name_zh: "痛苦"
          },
          disappointed: {
            code: "&#128542;",
            name_en: "Disappointed Face",
            name_ru: "Разочарованное лицо",
            name_zh: "失望"
          },
          sweat: {
            code: "&#128531;",
            name_en: "Downcast Face with Sweat",
            name_ru: "Печальное лицо с каплей пота",
            name_zh: "汗"
          },
          weary: {
            code: "&#128553;",
            name_en: "Weary Face",
            name_ru: "Изнурённое лицо",
            name_zh: "累死了"
          },
          tired_face: {
            code: "&#128555;",
            name_en: "Tired Face",
            name_ru: "Уставшее лицо",
            name_zh: "累"
          },
          triumph: {
            code: "&#128548;",
            name_en: "Face with Steam From Nose",
            name_ru: "Лицо с дымком из ноздрей (раздражение)",
            name_zh: "傲慢"
          },
          rage: {
            code: "&#128545;",
            name_en: "Pouting Face",
            name_ru: "Разгневанное лицо",
            name_zh: "怒火中烧"
          },
          angry: {
            code: "&#128544;",
            name_en: "Angry Face",
            name_ru: "Злое лицо",
            name_zh: "生气"
          },
          cursing_face: {
            code: "&#129324;",
            name_en: "Face with Symbols on Mouth",
            name_ru: "Лицо, ругающееся бранью",
            name_zh: "嘴上有符号的脸"
          },
          smiling_imp: {
            code: "&#128520;",
            name_en: "Smiling Face with Horns",
            name_ru: "Лицо-демон с рожками (улыбка)",
            name_zh: "恶魔微笑"
          },
          imp: {
            code: "&#128127;",
            name_en: "Angry Face with Horns",
            name_ru: "Злой демон с рожками",
            name_zh: "生气的恶魔"
          },
          skull: {
            code: "&#128128;",
            name_en: "Skull",
            name_ru: "Череп",
            name_zh: "头骨"
          },
          skull_and_crossbones: {
            code: "&#9760;",
            name_en: "Skull and Crossbones",
            name_ru: "Череп и кости",
            name_zh: "骷髅"
          },
          poop: {
            code: "&#128169;",
            name_en: "Pile of Poo",
            name_ru: "Кучка какашки",
            name_zh: "大便"
          },
          clown_face: {
            code: "&#129313;",
            name_en: "Clown Face",
            name_ru: "Лицо клоуна",
            name_zh: "小丑脸"
          },
          japanese_ogre: {
            code: "&#128121;",
            name_en: "Ogre",
            name_ru: "Японский Огр (они)",
            name_zh: "食人魔"
          },
          japanese_goblin: {
            code: "&#128122;",
            name_en: "Goblin",
            name_ru: "Японский гоблин (тэнгу)",
            name_zh: "小妖精"
          },
          ghost: {
            code: "&#128123;",
            name_en: "Ghost",
            name_ru: "Привидение",
            name_zh: "鬼"
          },
          alien: {
            code: "&#128125;",
            name_en: "Alien",
            name_ru: "Инопланетянин",
            name_zh: "外星人"
          },
          space_invader: {
            code: "&#128126;",
            name_en: "Alien Monster",
            name_ru: "Пиксельный монстрик (инопланетянин)",
            name_zh: "外星怪物"
          },
          robot: {
            code: "&#129302;",
            name_en: "Robot",
            name_ru: "Робот",
            name_zh: "机器人"
          },
          smiley_cat: {
            code: "&#128570;",
            name_en: "Grinning Cat",
            name_ru: "Улыбающаяся кошка",
            name_zh: "大笑的猫"
          },
          smile_cat: {
            code: "&#128568;",
            name_en: "Grinning Cat with Smiling Eyes",
            name_ru: "Улыбающаяся кошка с прищуренными глазами",
            name_zh: "微笑的猫"
          },
          joy_cat: {
            code: "&#128569;",
            name_en: "Cat with Tears of Joy",
            name_ru: "Кошка со слезами радости",
            name_zh: "笑出眼泪的猫"
          },
          heart_eyes_cat: {
            code: "&#128571;",
            name_en: "Smiling Cat with Heart-Eyes",
            name_ru: "Кошка с сердечками вместо глаз",
            name_zh: "花痴的猫"
          },
          smirk_cat: {
            code: "&#128572;",
            name_en: "Cat with Wry Smile",
            name_ru: "Кошка с хитрой ухмылкой",
            name_zh: "奸笑的猫"
          },
          kissing_cat: {
            code: "&#128573;",
            name_en: "Kissing Cat",
            name_ru: "Целующая кошка",
            name_zh: "亲亲猫"
          },
          scream_cat: {
            code: "&#128576;",
            name_en: "Weary Cat",
            name_ru: "Кошка в шоке (испуганная)",
            name_zh: "疲倦的猫"
          },
          crying_cat_face: {
            code: "&#128575;",
            name_en: "Crying Cat",
            name_ru: "Плачущая кошка",
            name_zh: "哭泣的猫"
          },
          pouting_cat: {
            code: "&#128574;",
            name_en: "Pouting Cat",
            name_ru: "Кошка с недовольной гримасой",
            name_zh: "生气的猫"
          },
          see_no_evil: {
            code: "&#128584;",
            name_en: "See-No-Evil Monkey",
            name_ru: "Обезьяна, закрывающая глаза",
            name_zh: "非礼勿视"
          },
          hear_no_evil: {
            code: "&#128585;",
            name_en: "Hear-No-Evil Monkey",
            name_ru: "Обезьяна, закрывающая уши",
            name_zh: "非礼勿听"
          },
          speak_no_evil: {
            code: "&#128586;",
            name_en: "Speak-No-Evil Monkey",
            name_ru: "Обезьяна, закрывающая рот",
            name_zh: "非礼勿言"
          }
        }
      },
      emotions:{
        name_en:"Emotions",
        name_ru:"Эмоции",
        values:{
          kiss_mark: {
            code: "&#128139;",
            name_en: "Kiss Mark",
            name_ru: "След от поцелуя",
            name_zh: "唇印"
          },
          love_letter: {
            code: "&#128140;",
            name_en: "Love Letter",
            name_ru: "Любовное письмо",
            name_zh: "情书"
          },
          cupid: {
            code: "&#128152;",
            name_en: "Heart with Arrow",
            name_ru: "Сердце со стрелой",
            name_zh: "心中箭了"
          },
          gift_heart: {
            code: "&#128157;",
            name_en: "Heart with Ribbon",
            name_ru: "Сердце с лентой",
            name_zh: "系有缎带的心"
          },
          sparkling_heart: {
            code: "&#128150;",
            name_en: "Sparkling Heart",
            name_ru: "Сверкающее сердце",
            name_zh: "闪亮的心"
          },
          growing_heart: {
            code: "&#128151;",
            name_en: "Growing Heart",
            name_ru: "Растущее сердце",
            name_zh: "搏动的心"
          },
          beating_heart: {
            code: "&#128147;",
            name_en: "Beating Heart",
            name_ru: "Бьющееся сердце",
            name_zh: "心跳"
          },
          revolving_hearts: {
            code: "&#128158;",
            name_en: "Revolving Hearts",
            name_ru: "Вращающиеся сердца",
            name_zh: "旋转的心"
          },
          two_hearts: {
            code: "&#128149;",
            name_en: "Two Hearts",
            name_ru: "Два сердца",
            name_zh: "两颗心"
          },
          heart_decoration: {
            code: "&#128159;",
            name_en: "Heart Decoration",
            name_ru: "Сердечный орнамент",
            name_zh: "心型装饰"
          },
          heavy_heart_exclamation: {
            code: "&#10083;",
            name_en: "Heavy Heart Exclamation",
            name_ru: "Сердечное восклицание",
            name_zh: "心叹号"
          },
          broken_heart: {
            code: "&#128148;",
            name_en: "Broken Heart",
            name_ru: "Разбитое сердце",
            name_zh: "心碎"
          },
          heart: {
            code: "&#10084;",
            name_en: "Red Heart",
            name_ru: "Красное сердце",
            name_zh: "红心"
          },
          orange_heart: {
            code: "&#129505;",
            name_en: "Orange Heart",
            name_ru: "Оранжевое сердце",
            name_zh: "橙心"
          },
          yellow_heart: {
            code: "&#128155;",
            name_en: "Yellow Heart",
            name_ru: "Жёлтое сердце",
            name_zh: "黄心"
          },
          green_heart: {
            code: "&#128154;",
            name_en: "Green Heart",
            name_ru: "Зелёное сердце",
            name_zh: "绿心"
          },
          blue_heart: {
            code: "&#128153;",
            name_en: "Blue Heart",
            name_ru: "Синее сердце",
            name_zh: "蓝心"
          },
          purple_heart: {
            code: "&#128156;",
            name_en: "Purple Heart",
            name_ru: "Фиолетовое сердце",
            name_zh: "紫心"
          },
          black_heart: {
            code: "&#128420;",
            name_en: "Black Heart",
            name_ru: "Чёрное сердце",
            name_zh: "黑心"
          },
          hundred_points: {
            code: "&#128175;",
            name_en: "Hundred Points",
            name_ru: "Сто баллов (сто процентов)",
            name_zh: "一百分"
          },
          anger_symbol: {
            code: "&#128162;",
            name_en: "Anger Symbol",
            name_ru: "Символ злости",
            name_zh: "怒"
          },
          collision: {
            code: "&#128165;",
            name_en: "Collision",
            name_ru: "Взрыв (Бум!)",
            name_zh: "爆炸"
          },
          dizzy: {
            code: "&#128171;",
            name_en: "Dizzy",
            name_ru: "Головокружение (звёздочки)",
            name_zh: "头晕"
          },
          sweat_droplets: {
            code: "&#128166;",
            name_en: "Sweat Droplets",
            name_ru: "Капельки пота",
            name_zh: "汗滴"
          },
          dashing_away: {
            code: "&#128168;",
            name_en: "Dashing Away",
            name_ru: "Шлейф движения (пар)",
            name_zh: "尾气"
          },
          hole: {
            code: "&#128371;",
            name_en: "Hole",
            name_ru: "Дыра",
            name_zh: "洞"
          },
          bomb: {
            code: "&#128163;",
            name_en: "Bomb",
            name_ru: "Бомба",
            name_zh: "炸弹"
          },
          speech_balloon: {
            code: "&#128172;",
            name_en: "Speech Balloon",
            name_ru: "Реплика (текстовый пузырь)",
            name_zh: "话语气泡"
          },
          eye_in_speech_bubble: {
            code: "&#128065;&#65039;&#8205;&#128488;&#65039;",
            name_en: "Eye in Speech Bubble",
            name_ru: "Глаз в облачке",
            name_zh: "对话框中的眼睛"
          },
          left_speech_bubble: {
            code: "&#128488;",
            name_en: "Left Speech Bubble",
            name_ru: "Облачко-реплика, смотрящее влево",
            name_zh: "朝左的对话框"
          },
          right_anger_bubble: {
            code: "&#128495;",
            name_en: "Right Anger Bubble",
            name_ru: "Злой пузырь (вправо)",
            name_zh: "愤怒话语气泡"
          },
          thought_balloon: {
            code: "&#128173;",
            name_en: "Thought Balloon",
            name_ru: "Мыслительный пузырь",
            name_zh: "内心活动气泡"
          },
          zzz: {
            code: "&#128164;",
            name_en: "Zzz",
            name_ru: "Сон (храп)",
            name_zh: "睡着"
          }
        }
      },
      people:{
        name_en: "People", 
        name_ru: "Люди",
        values:{
          wave: {
            code: "&#128075;",
            name_en: "Waving Hand",
            name_ru: "Машущая рука",
            name_zh: "挥手"
          },
          raised_back_of_hand: {
            code: "&#129306;",
            name_en: "Raised Back of Hand",
            name_ru: "Поднятая тыльная сторона руки",
            name_zh: "立起的手背"
          },
          hand_splayed: {
            code: "&#128400;",
            name_en: "Raised Hand with Fingers Splayed",
            name_ru: "Поднятая рука с растопыренными пальцами",
            name_zh: "手掌"
          },
          raised_hand: {
            code: "&#9995;",
            name_en: "Raised Hand",
            name_ru: "Поднятая рука (ладонь)",
            name_zh: "举起手"
          },
          vulcan_salute: {
            code: "&#128406;",
            name_en: "Vulcan Salute",
            name_ru: "Приветствие Вулкана (Спок)",
            name_zh: "瓦肯举手礼"
          },
          ok_hand: {
            code: "&#128076;",
            name_en: "OK Hand",
            name_ru: "Жест «ОК»",
            name_zh: "OK"
          },
          v_hand: {
            code: "&#9996;",
            name_en: "Victory Hand",
            name_ru: "Жест «Победа» (V)",
            name_zh: "胜利手势"
          },
          crossed_fingers: {
            code: "&#129310;",
            name_en: "Crossed Fingers",
            name_ru: "Скрещенные пальцы (на удачу)",
            name_zh: "交叉的手指"
          },
          love_you_gesture: {
            code: "&#129311;",
            name_en: "Love-You Gesture",
            name_ru: "Жест «I love you»",
            name_zh: "爱你的手势"
          },
          sign_of_the_horns: {
            code: "&#129304;",
            name_en: "Sign of the Horns",
            name_ru: "Рок-жест (коза)",
            name_zh: "摇滚"
          },
          call_me_hand: {
            code: "&#129305;",
            name_en: "Call Me Hand",
            name_ru: "Жест «позвони мне»",
            name_zh: "给我打电话"
          },
          point_left: {
            code: "&#128072;",
            name_en: "Backhand Index Pointing Left",
            name_ru: "Указательным пальцем влево",
            name_zh: "反手食指向左指"
          },
          point_right: {
            code: "&#128073;",
            name_en: "Backhand Index Pointing Right",
            name_ru: "Указательным пальцем вправо",
            name_zh: "反手食指向右指"
          },
          point_up_2: {
            code: "&#128070;",
            name_en: "Backhand Index Pointing Up",
            name_ru: "Указательным пальцем вверх (обратная ладонь)",
            name_zh: "反手食指向上指"
          },
          middle_finger: {
            code: "&#128405;",
            name_en: "Middle Finger",
            name_ru: "Средний палец",
            name_zh: "竖中指"
          },
          point_down: {
            code: "&#128071;",
            name_en: "Backhand Index Pointing Down",
            name_ru: "Указательным пальцем вниз (обратная ладонь)",
            name_zh: "反手食指向下指"
          },
          point_up: {
            code: "&#9757;",
            name_en: "Index Pointing Up",
            name_ru: "Указательный палец вверх",
            name_zh: "食指向上指"
          },
          thumbs_up: {
            code: "&#128077;",
            name_en: "Thumbs Up",
            name_ru: "Большой палец вверх (лайк)",
            name_zh: "拇指向上"
          },
          thumbs_down: {
            code: "&#128078;",
            name_en: "Thumbs Down",
            name_ru: "Большой палец вниз (дизлайк)",
            name_zh: "拇指向下"
          },
          fist_raised: {
            code: "&#9994;",
            name_en: "Raised Fist",
            name_ru: "Поднятый кулак",
            name_zh: "举起拳头"
          },
          fist_oncoming: {
            code: "&#128074;",
            name_en: "Oncoming Fist",
            name_ru: "Кулак вперёд (бокс)",
            name_zh: "出拳"
          },
          fist_left: {
            code: "&#129307;",
            name_en: "Left-Facing Fist",
            name_ru: "Кулак, направленный влево",
            name_zh: "朝左的拳头"
          },
          fist_right: {
            code: "&#129308;",
            name_en: "Right-Facing Fist",
            name_ru: "Кулак, направленный вправо",
            name_zh: "朝右的拳头"
          },
          clap: {
            code: "&#128079;",
            name_en: "Clapping Hands",
            name_ru: "Аплодисменты",
            name_zh: "鼓掌"
          },
          raised_hands: {
            code: "&#128588;",
            name_en: "Raising Hands",
            name_ru: "Руки, поднятые вверх (ура!)",
            name_zh: "举双手"
          },
          open_hands: {
            code: "&#128080;",
            name_en: "Open Hands",
            name_ru: "Открытые ладони",
            name_zh: "张开双手"
          },
          palms_up_together: {
            code: "&#129330;",
            name_en: "Palms Up Together",
            name_ru: "Ладони вместе (чашечкой)",
            name_zh: "掌心向上托起"
          },
          handshake: {
            code: "&#129309;",
            name_en: "Handshake",
            name_ru: "Рукопожатие",
            name_zh: "握手"
          },
          pray: {
            code: "&#128591;",
            name_en: "Folded Hands",
            name_ru: "Сложенные руки (молитва / просьба)",
            name_zh: "双手合十"
          },
          writing_hand: {
            code: "&#9997;",
            name_en: "Writing Hand",
            name_ru: "Пишущая рука",
            name_zh: "写字"
          },
          nail_care: {
            code: "&#128133;",
            name_en: "Nail Polish",
            name_ru: "Красить ногти (рука)",
            name_zh: "涂指甲油"
          },
          selfie: {
            code: "&#129331;",
            name_en: "Selfie",
            name_ru: "Селфи (рука с телефоном)",
            name_zh: "自拍"
          },
          muscle: {
            code: "&#128170;",
            name_en: "Flexed Biceps",
            name_ru: "Сгиб biceps (сила)",
            name_zh: "肌肉"
          },
          leg: {
            code: "&#129461;",
            name_en: "Leg",
            name_ru: "Нога",
            name_zh: "腿"
          },
          foot: {
            code: "&#129462;",
            name_en: "Foot",
            name_ru: "Стопа",
            name_zh: "脚"
          },
          ear: {
            code: "&#128066;",
            name_en: "Ear",
            name_ru: "Ухо",
            name_zh: "耳朵"
          },
          nose: {
            code: "&#128067;",
            name_en: "Nose",
            name_ru: "Нос",
            name_zh: "鼻子"
          },
          brain: {
            code: "&#129504;",
            name_en: "Brain",
            name_ru: "Мозг",
            name_zh: "大脑"
          },
          tooth: {
            code: "&#129463;",
            name_en: "Tooth",
            name_ru: "Зуб",
            name_zh: "牙齿"
          },
          bone: {
            code: "&#129460;",
            name_en: "Bone",
            name_ru: "Кость",
            name_zh: "骨头"
          },
          eyes: {
            code: "&#128064;",
            name_en: "Eyes",
            name_ru: "Глаза",
            name_zh: "双眼"
          },
          eye: {
            code: "&#128065;",
            name_en: "Eye",
            name_ru: "Глаз",
            name_zh: "眼睛"
          },
          tongue: {
            code: "&#128069;",
            name_en: "Tongue",
            name_ru: "Язык",
            name_zh: "舌头"
          },
          lips: {
            code: "&#128068;",
            name_en: "Mouth",
            name_ru: "Губы (рот)",
            name_zh: "嘴"
          },
          baby: {
            code: "&#128118;",
            name_en: "Baby",
            name_ru: "Младенец",
            name_zh: "小宝贝"
          },
          child: {
            code: "&#129490;",
            name_en: "Child",
            name_ru: "Ребёнок",
            name_zh: "儿童"
          },
          boy: {
            code: "&#128102;",
            name_en: "Boy",
            name_ru: "Мальчик",
            name_zh: "男孩"
          },
          girl: {
            code: "&#128103;",
            name_en: "Girl",
            name_ru: "Девочка",
            name_zh: "女孩"
          },
          adult: {
            code: "&#129489;",
            name_en: "Person",
            name_ru: "Взрослый (человек)",
            name_zh: "成人"
          },
          blond_person: {
            code: "&#128113;",
            name_en: "Person: Blond Hair",
            name_ru: "Человек с светлыми волосами",
            name_zh: "金色头发的人"
          },
          man: {
            code: "&#128104;",
            name_en: "Man",
            name_ru: "Мужчина",
            name_zh: "男人"
          },
          blond_man: {
            code: "&#128113;&#8205;&#9794;&#65039;",
            name_en: "Man: Blond Hair",
            name_ru: "Мужчина со светлыми волосами",
            name_zh: "金发男"
          },
          man_red_hair: {
            code: "&#128104;&#8205;&#129456;",
            name_en: "Man: Red Hair",
            name_ru: "Мужчина с рыжими волосами",
            name_zh: "男人：红发"
          },
          man_curly_hair: {
            code: "&#128104;&#8205;&#129457;",
            name_en: "Man: Curly Hair",
            name_ru: "Мужчина с кудрявыми волосами",
            name_zh: "男人：卷发"
          },
          man_white_hair: {
            code: "&#128104;&#8205;&#129459;",
            name_en: "Man: White Hair",
            name_ru: "Мужчина с седыми волосами",
            name_zh: "男人：白发"
          },
          man_bald: {
            code: "&#128104;&#8205;&#129458;",
            name_en: "Man: Bald",
            name_ru: "Мужчина лысый",
            name_zh: "男人：秃顶"
          },
          bearded_person: {
            code: "&#129492;",
            name_en: "Person: Beard",
            name_ru: "Человек с бородой",
            name_zh: "有胡子的人"
          },
          woman: {
            code: "&#128105;",
            name_en: "Woman",
            name_ru: "Женщина",
            name_zh: "女人"
          },
          blond_woman: {
            code: "&#128113;&#8205;&#9792;&#65039;",
            name_en: "Woman: Blond Hair",
            name_ru: "Женщина со светлыми волосами",
            name_zh: "金发女"
          },
          woman_red_hair: {
            code: "&#128105;&#8205;&#129456;",
            name_en: "Woman: Red Hair",
            name_ru: "Женщина с рыжими волосами",
            name_zh: "女人：红发"
          },
          woman_curly_hair: {
            code: "&#128105;&#8205;&#129457;",
            name_en: "Woman: Curly Hair",
            name_ru: "Женщина с кудрявыми волосами",
            name_zh: "女人：卷发"
          },
          woman_white_hair: {
            code: "&#128105;&#8205;&#129459;",
            name_en: "Woman: White Hair",
            name_ru: "Женщина с седыми волосами",
            name_zh: "女人：白发"
          },
          woman_bald: {
            code: "&#128105;&#8205;&#129458;",
            name_en: "Woman: Bald",
            name_ru: "Женщина лысая",
            name_zh: "女人：秃顶"
          },
          older_adult: {
            code: "&#129491;",
            name_en: "Older Person",
            name_ru: "Пожилой человек",
            name_zh: "老年人"
          },
          old_man: {
            code: "&#128116;",
            name_en: "Old Man",
            name_ru: "Старик",
            name_zh: "老爷爷"
          },
          old_woman: {
            code: "&#128117;",
            name_en: "Old Woman",
            name_ru: "Старушка",
            name_zh: "老奶奶"
          },
          person_frowning: {
            code: "&#128589;",
            name_en: "Person Frowning",
            name_ru: "Хмурящийся человек",
            name_zh: "皱眉的人"
          },
          man_frowning: {
            code: "&#128589;&#8205;&#9794;&#65039;",
            name_en: "Man Frowning",
            name_ru: "Мужчина, хмурящийся",
            name_zh: "皱眉的男人"
          },
          woman_frowning: {
            code: "&#128589;&#8205;&#9792;&#65039;",
            name_en: "Woman Frowning",
            name_ru: "Женщина, хмурящаяся",
            name_zh: "皱眉的女人"
          },
          person_pouting: {
            code: "&#128590;",
            name_en: "Person Pouting",
            name_ru: "Надутый (сердитый) человек",
            name_zh: "撅嘴的人"
          },
          man_pouting: {
            code: "&#128590;&#8205;&#9794;&#65039;",
            name_en: "Man Pouting",
            name_ru: "Мужчина, надутый (сердитый)",
            name_zh: "撅嘴的男人"
          },
          woman_pouting: {
            code: "&#128590;&#8205;&#9792;&#65039;",
            name_en: "Woman Pouting",
            name_ru: "Женщина, надутый (сердитый) вид",
            name_zh: "撅嘴的女人"
          },
          person_gesturing_no: {
            code: "&#128581;",
            name_en: "Person Gesturing No",
            name_ru: "Человек, показывающий «нет»",
            name_zh: "做“不”手势的人"
          },
          man_gesturing_no: {
            code: "&#128581;&#8205;&#9794;&#65039;",
            name_en: "Man Gesturing No",
            name_ru: "Мужчина, показывающий «нет»",
            name_zh: "做“不”手势的男人"
          },
          woman_gesturing_no: {
            code: "&#128581;&#8205;&#9792;&#65039;",
            name_en: "Woman Gesturing No",
            name_ru: "Женщина, показывающая «нет»",
            name_zh: "做“不”手势的女人"
          },
          person_gesturing_ok: {
            code: "&#128582;",
            name_en: "Person Gesturing OK",
            name_ru: "Человек, показывающий «ок»",
            name_zh: "做“好的”手势的人"
          },
          man_gesturing_ok: {
            code: "&#128582;&#8205;&#9794;&#65039;",
            name_en: "Man Gesturing OK",
            name_ru: "Мужчина, показывающий «ок»",
            name_zh: "做“好的”手势的男人"
          },
          woman_gesturing_ok: {
            code: "&#128582;&#8205;&#9792;&#65039;",
            name_en: "Woman Gesturing OK",
            name_ru: "Женщина, показывающая «ок»",
            name_zh: "做“好的”手势的女人"
          },
          person_tipping_hand: {
            code: "&#128129;",
            name_en: "Person Tipping Hand",
            name_ru: "Человек, показывающий рукой (информирует)",
            name_zh: "前台的人"
          },
          man_tipping_hand: {
            code: "&#128129;&#8205;&#9794;&#65039;",
            name_en: "Man Tipping Hand",
            name_ru: "Мужчина, показывающий рукой (официант)",
            name_zh: "前台的男人"
          },
          woman_tipping_hand: {
            code: "&#128129;&#8205;&#9792;&#65039;",
            name_en: "Woman Tipping Hand",
            name_ru: "Женщина, показывающая рукой (официантка)",
            name_zh: "前台的女人"
          },
          person_raising_hand: {
            code: "&#128587;",
            name_en: "Person Raising Hand",
            name_ru: "Человек, поднимающий руку",
            name_zh: "举手的人"
          },
          man_raising_hand: {
            code: "&#128587;&#8205;&#9794;&#65039;",
            name_en: "Man Raising Hand",
            name_ru: "Мужчина, поднимающий руку",
            name_zh: "举手的男人"
          },
          woman_raising_hand: {
            code: "&#128587;&#8205;&#9792;&#65039;",
            name_en: "Woman Raising Hand",
            name_ru: "Женщина, поднимающая руку",
            name_zh: "举手的女人"
          },
          person_bowing: {
            code: "&#128583;",
            name_en: "Person Bowing",
            name_ru: "Человек кланяется",
            name_zh: "鞠躬的人"
          },
          man_bowing: {
            code: "&#128583;&#8205;&#9794;&#65039;",
            name_en: "Man Bowing",
            name_ru: "Мужчина, кланяющийся",
            name_zh: "鞠躬的男人"
          },
          woman_bowing: {
            code: "&#128583;&#8205;&#9792;&#65039;",
            name_en: "Woman Bowing",
            name_ru: "Женщина, кланяющаяся",
            name_zh: "鞠躬的女人"
          },
          facepalm: {
            code: "&#129318;",
            name_en: "Person Facepalming",
            name_ru: "Человек, делающий фейспалм",
            name_zh: "捂脸"
          },
          man_facepalming: {
            code: "&#129318;&#8205;&#9794;&#65039;",
            name_en: "Man Facepalming",
            name_ru: "Мужчина, делающий фейспалм",
            name_zh: "捂脸的男人"
          },
          woman_facepalming: {
            code: "&#129318;&#8205;&#9792;&#65039;",
            name_en: "Woman Facepalming",
            name_ru: "Женщина, делающая фейспалм",
            name_zh: "捂脸的女人"
          },
          shrug: {
            code: "&#129335;",
            name_en: "Person Shrugging",
            name_ru: "Человек, пожимающий плечами",
            name_zh: "耸肩"
          },
          man_shrug: {
            code: "&#129335;&#8205;&#9794;&#65039;",
            name_en: "Man Shrugging",
            name_ru: "Мужчина, пожимающий плечами",
            name_zh: "耸肩的男人"
          },
          woman_shrug: {
            code: "&#129335;&#8205;&#9792;&#65039;",
            name_en: "Woman Shrugging",
            name_ru: "Женщина, пожимающая плечами",
            name_zh: "耸肩的女人"
          },
          man_health_worker: {
            code: "&#128104;&#8205;&#9877;&#65039;",
            name_en: "Man Health Worker",
            name_ru: "Мужчина‑медработник",
            name_zh: "男卫生工作者"
          },
          woman_health_worker: {
            code: "&#128105;&#8205;&#9877;&#65039;",
            name_en: "Woman Health Worker",
            name_ru: "Женщина‑медработник",
            name_zh: "女卫生工作者"
          },
          man_student: {
            code: "&#128104;&#8205;&#127891;",
            name_en: "Man Student",
            name_ru: "Мужчина‑студент",
            name_zh: "男学生"
          },
          woman_student: {
            code: "&#128105;&#8205;&#127891;",
            name_en: "Woman Student",
            name_ru: "Женщина‑студентка",
            name_zh: "女学生"
          },
          man_teacher: {
            code: "&#128104;&#8205;&#127979;",
            name_en: "Man Teacher",
            name_ru: "Мужчина‑учитель",
            name_zh: "男老师"
          },
          woman_teacher: {
            code: "&#128105;&#8205;&#127979;",
            name_en: "Woman Teacher",
            name_ru: "Женщина‑учительница",
            name_zh: "女老师"
          },
          man_judge: {
            code: "&#128104;&#8205;&#9878;&#65039;",
            name_en: "Man Judge",
            name_ru: "Мужчина‑судья",
            name_zh: "男法官"
          },
          woman_judge: {
            code: "&#128105;&#8205;&#9878;&#65039;",
            name_en: "Woman Judge",
            name_ru: "Женщина‑судья",
            name_zh: "女法官"
          },
          man_farmer: {
            code: "&#128104;&#8205;&#127806;",
            name_en: "Man Farmer",
            name_ru: "Мужчина‑фермер",
            name_zh: "男农民"
          },
          woman_farmer: {
            code: "&#128105;&#8205;&#127806;",
            name_en: "Woman Farmer",
            name_ru: "Женщина‑фермер",
            name_zh: "女农民"
          },
          man_cook: {
            code: "&#128104;&#8205;&#127859;",
            name_en: "Man Cook",
            name_ru: "Мужчина‑повар",
            name_zh: "男厨师"
          },
          woman_cook: {
            code: "&#128105;&#8205;&#127859;",
            name_en: "Woman Cook",
            name_ru: "Женщина‑повар",
            name_zh: "女厨师"
          },
          man_mechanic: {
            code: "&#128104;&#8205;&#128295;",
            name_en: "Man Mechanic",
            name_ru: "Мужчина‑механик",
            name_zh: "男技工"
          },
          woman_mechanic: {
            code: "&#128105;&#8205;&#128295;",
            name_en: "Woman Mechanic",
            name_ru: "Женщина‑механик",
            name_zh: "女技工"
          },
          man_factory_worker: {
            code: "&#128104;&#8205;&#127981;",
            name_en: "Man Factory Worker",
            name_ru: "Мужчина‑рабочий (фабрика)",
            name_zh: "男工人"
          },
          woman_factory_worker: {
            code: "&#128105;&#8205;&#127981;",
            name_en: "Woman Factory Worker",
            name_ru: "Женщина‑рабочая (фабрика)",
            name_zh: "女工人"
          },
          man_office_worker: {
            code: "&#128104;&#8205;&#128188;",
            name_en: "Man Office Worker",
            name_ru: "Мужчина‑офисный работник",
            name_zh: "男白领"
          },
          woman_office_worker: {
            code: "&#128105;&#8205;&#128188;",
            name_en: "Woman Office Worker",
            name_ru: "Женщина‑офисный работник",
            name_zh: "女白领"
          },
          man_scientist: {
            code: "&#128104;&#8205;&#128300;",
            name_en: "Man Scientist",
            name_ru: "Мужчина‑учёный",
            name_zh: "男科学家"
          },
          woman_scientist: {
            code: "&#128105;&#8205;&#128300;",
            name_en: "Woman Scientist",
            name_ru: "Женщина‑учёная",
            name_zh: "女科学家"
          },
          man_technologist: {
            code: "&#128104;&#8205;&#128187;",
            name_en: "Man Technologist",
            name_ru: "Мужчина‑айтишник",
            name_zh: "男程序员"
          },
          woman_technologist: {
            code: "&#128105;&#8205;&#128187;",
            name_en: "Woman Technologist",
            name_ru: "Женщина‑айтишница",
            name_zh: "女程序员"
          },
          man_singer: {
            code: "&#128104;&#8205;&#127908;",
            name_en: "Man Singer",
            name_ru: "Мужчина‑певец",
            name_zh: "男歌手"
          },
          woman_singer: {
            code: "&#128105;&#8205;&#127908;",
            name_en: "Woman Singer",
            name_ru: "Женщина‑певица",
            name_zh: "女歌手"
          },
          man_artist: {
            code: "&#128104;&#8205;&#127912;",
            name_en: "Man Artist",
            name_ru: "Мужчина‑художник",
            name_zh: "男艺术家"
          },
          woman_artist: {
            code: "&#128105;&#8205;&#127912;",
            name_en: "Woman Artist",
            name_ru: "Женщина‑художница",
            name_zh: "女艺术家"
          },
          man_pilot: {
            code: "&#128104;&#8205;&#9992;&#65039;",
            name_en: "Man Pilot",
            name_ru: "Мужчина‑пилот",
            name_zh: "男飞行员"
          },
          woman_pilot: {
            code: "&#128105;&#8205;&#9992;&#65039;",
            name_en: "Woman Pilot",
            name_ru: "Женщина‑пилот",
            name_zh: "女飞行员"
          },
          man_astronaut: {
            code: "&#128104;&#8205;&#128640;",
            name_en: "Man Astronaut",
            name_ru: "Мужчина‑космонавт",
            name_zh: "男宇航员"
          },
          woman_astronaut: {
            code: "&#128105;&#8205;&#128640;",
            name_en: "Woman Astronaut",
            name_ru: "Женщина‑космонавт",
            name_zh: "女宇航员"
          },
          man_firefighter: {
            code: "&#128104;&#8205;&#128658;",
            name_en: "Man Firefighter",
            name_ru: "Мужчина‑пожарный",
            name_zh: "男消防员"
          },
          woman_firefighter: {
            code: "&#128105;&#8205;&#128658;",
            name_en: "Woman Firefighter",
            name_ru: "Женщина‑пожарная",
            name_zh: "女消防员"
          },
          police_officer: {
            code: "&#128110;",
            name_en: "Police Officer",
            name_ru: "Полицейский (без гендера)",
            name_zh: "警察"
          },
          man_police_officer: {
            code: "&#128110;&#8205;&#9794;&#65039;",
            name_en: "Man Police Officer",
            name_ru: "Мужчина‑полицейский",
            name_zh: "男警察"
          },
          woman_police_officer: {
            code: "&#128110;&#8205;&#9792;&#65039;",
            name_en: "Woman Police Officer",
            name_ru: "Женщина‑полицейский",
            name_zh: "女警察"
          },
          detective: {
            code: "&#128373;",
            name_en: "Detective",
            name_ru: "Детектив (без гендера)",
            name_zh: "侦探"
          },
          man_detective: {
            code: "&#128373;&#65039;&#8205;&#9794;&#65039;",
            name_en: "Man Detective",
            name_ru: "Мужчина‑детектив",
            name_zh: "男侦探"
          },
          woman_detective: {
            code: "&#128373;&#65039;&#8205;&#9792;&#65039;",
            name_en: "Woman Detective",
            name_ru: "Женщина‑детектив",
            name_zh: "女侦探"
          },
          guard: {
            code: "&#128130;",
            name_en: "Guard",
            name_ru: "Гвардеец (без гендера)",
            name_zh: "卫兵"
          },
          man_guard: {
            code: "&#128130;&#8205;&#9794;&#65039;",
            name_en: "Man Guard",
            name_ru: "Мужчина‑гвардеец",
            name_zh: "男卫兵"
          },
          woman_guard: {
            code: "&#128130;&#8205;&#9792;&#65039;",
            name_en: "Woman Guard",
            name_ru: "Женщина‑гвардеец",
            name_zh: "女卫兵"
          },
          construction_worker: {
            code: "&#128119;",
            name_en: "Construction Worker",
            name_ru: "Строитель (без гендера)",
            name_zh: "建筑工人"
          },
          man_construction_worker: {
            code: "&#128119;&#8205;&#9794;&#65039;",
            name_en: "Man Construction Worker",
            name_ru: "Мужчина‑строитель",
            name_zh: "男建筑工人"
          },
          woman_construction_worker: {
            code: "&#128119;&#8205;&#9792;&#65039;",
            name_en: "Woman Construction Worker",
            name_ru: "Женщина‑строитель",
            name_zh: "女建筑工人"
          },
          prince: {
            code: "&#129332;",
            name_en: "Prince",
            name_ru: "Принц",
            name_zh: "王子"
          },
          princess: {
            code: "&#128120;",
            name_en: "Princess",
            name_ru: "Принцесса",
            name_zh: "公主"
          },
          person_wearing_turban: {
            code: "&#128115;",
            name_en: "Person Wearing Turban",
            name_ru: "Человек в тюрбане",
            name_zh: "戴头巾的人"
          },
          man_wearing_turban: {
            code: "&#128115;&#8205;&#9794;&#65039;",
            name_en: "Man Wearing Turban",
            name_ru: "Мужчина в тюрбане",
            name_zh: "戴头巾的男人"
          },
          woman_wearing_turban: {
            code: "&#128115;&#8205;&#9792;&#65039;",
            name_en: "Woman Wearing Turban",
            name_ru: "Женщина в тюрбане",
            name_zh: "戴头巾的女人"
          },
          man_with_chinese_cap: {
            code: "&#128114;",
            name_en: "Man with Chinese Cap",
            name_ru: "Мужчина в китайской шапочке",
            name_zh: "戴瓜皮帽的人"
          },
          woman_with_headscarf: {
            code: "&#129493;",
            name_en: "Woman with Headscarf",
            name_ru: "Женщина в хиджабе/платке",
            name_zh: "戴头巾的女人"
          },
          man_in_tuxedo: {
            code: "&#129333;",
            name_en: "Man in Tuxedo",
            name_ru: "Жених (в смокинге)",
            name_zh: "穿燕尾服的男人"
          },
          bride_with_veil: {
            code: "&#128112;",
            name_en: "Bride with Veil",
            name_ru: "Невеста (с фатой)",
            name_zh: "戴头纱的新娘"
          },
          pregnant_woman: {
            code: "&#129328;",
            name_en: "Pregnant Woman",
            name_ru: "Беременная женщина",
            name_zh: "孕妇"
          },
          breast_feeding: {
            code: "&#129329;",
            name_en: "Breast-Feeding",
            name_ru: "Кормление грудью",
            name_zh: "母乳喂养"
          },
          baby_angel: {
            code: "&#128124;",
            name_en: "Baby Angel",
            name_ru: "Младенец‑ангел",
            name_zh: "小天使"
          },
          santa: {
            code: "&#127877;",
            name_en: "Santa Claus",
            name_ru: "Дед Мороз (Санта)",
            name_zh: "圣诞老人"
          },
          mrs_claus: {
            code: "&#129334;",
            name_en: "Mrs. Claus",
            name_ru: "Миссис Клаус",
            name_zh: "圣诞奶奶"
          },
          superhero: {
            code: "&#129464;",
            name_en: "Superhero",
            name_ru: "Супергерой (без гендера)",
            name_zh: "超级英雄"
          },
          man_superhero: {
            code: "&#129464;&#8205;&#9794;&#65039;",
            name_en: "Man Superhero",
            name_ru: "Супергерой‑мужчина",
            name_zh: "男超级英雄"
          },
          woman_superhero: {
            code: "&#129464;&#8205;&#9792;&#65039;",
            name_en: "Woman Superhero",
            name_ru: "Супергерой‑женщина",
            name_zh: "女超级英雄"
          },
          supervillain: {
            code: "&#129465;",
            name_en: "Supervillain",
            name_ru: "Суперзлодей (без гендера)",
            name_zh: "超级大坏蛋"
          },
          man_supervillain: {
            code: "&#129465;&#8205;&#9794;&#65039;",
            name_en: "Man Supervillain",
            name_ru: "Суперзлодей‑мужчина",
            name_zh: "男超级大坏蛋"
          },
          woman_supervillain: {
            code: "&#129465;&#8205;&#9792;&#65039;",
            name_en: "Woman Supervillain",
            name_ru: "Суперзлодей‑женщина",
            name_zh: "女超级大坏蛋"
          },
          mage: {
            code: "&#129497;",
            name_en: "Mage",
            name_ru: "Маг (без гендера)",
            name_zh: "法师"
          },
          man_mage: {
            code: "&#129497;&#8205;&#9794;&#65039;",
            name_en: "Man Mage",
            name_ru: "Мужчина‑маг",
            name_zh: "男法师"
          },
          woman_mage: {
            code: "&#129497;&#8205;&#9792;&#65039;",
            name_en: "Woman Mage",
            name_ru: "Женщина‑маг",
            name_zh: "女法师"
          },
          fairy: {
            code: "&#129498;",
            name_en: "Fairy",
            name_ru: "Фея (без гендера)",
            name_zh: "精灵"
          },
          man_fairy: {
            code: "&#129498;&#8205;&#9794;&#65039;",
            name_en: "Man Fairy",
            name_ru: "Мужчина‑фея",
            name_zh: "男精灵"
          },
          woman_fairy: {
            code: "&#129498;&#8205;&#9792;&#65039;",
            name_en: "Woman Fairy",
            name_ru: "Женщина‑фея",
            name_zh: "女精灵"
          },
          vampire: {
            code: "&#129499;",
            name_en: "Vampire",
            name_ru: "Вампир (без гендера)",
            name_zh: "吸血鬼"
          },
          man_vampire: {
            code: "&#129499;&#8205;&#9794;&#65039;",
            name_en: "Man Vampire",
            name_ru: "Мужчина‑вампир",
            name_zh: "男吸血鬼"
          },
          woman_vampire: {
            code: "&#129499;&#8205;&#9792;&#65039;",
            name_en: "Woman Vampire",
            name_ru: "Женщина‑вампир",
            name_zh: "女吸血鬼"
          },
          merperson: {
            code: "&#129500;",
            name_en: "Merperson",
            name_ru: "Русал(к)а (без гендера)",
            name_zh: "人鱼"
          },
          merman: {
            code: "&#129500;&#8205;&#9794;&#65039;",
            name_en: "Merman",
            name_ru: "Русал (мужчина)",
            name_zh: "男人鱼"
          },
          mermaid: {
            code: "&#129500;&#8205;&#9792;&#65039;",
            name_en: "Mermaid",
            name_ru: "Русалка (женщина)",
            name_zh: "美人鱼"
          },
          elf: {
            code: "&#129501;",
            name_en: "Elf",
            name_ru: "Эльф (без гендера)",
            name_zh: "小精灵"
          },
          man_elf: {
            code: "&#129501;&#8205;&#9794;&#65039;",
            name_en: "Man Elf",
            name_ru: "Эльф‑мужчина",
            name_zh: "男小精灵"
          },
          woman_elf: {
            code: "&#129501;&#8205;&#9792;&#65039;",
            name_en: "Woman Elf",
            name_ru: "Эльф‑женщина",
            name_zh: "女小精灵"
          },
          genie: {
            code: "&#129502;",
            name_en: "Genie",
            name_ru: "Джин (без гендера)",
            name_zh: "妖怪"
          },
          man_genie: {
            code: "&#129502;&#8205;&#9794;&#65039;",
            name_en: "Man Genie",
            name_ru: "Джин‑мужчина",
            name_zh: "男妖怪"
          },
          woman_genie: {
            code: "&#129502;&#8205;&#9792;&#65039;",
            name_en: "Woman Genie",
            name_ru: "Джин‑женщина",
            name_zh: "女妖怪"
          },
          zombie: {
            code: "&#129503;",
            name_en: "Zombie",
            name_ru: "Зомби (без гендера)",
            name_zh: "僵尸"
          },
          man_zombie: {
            code: "&#129503;&#8205;&#9794;&#65039;",
            name_en: "Man Zombie",
            name_ru: "Зомби‑мужчина",
            name_zh: "男僵尸"
          },
          woman_zombie: {
            code: "&#129503;&#8205;&#9792;&#65039;",
            name_en: "Woman Zombie",
            name_ru: "Зомби‑женщина",
            name_zh: "女僵尸"
          },
          person_getting_massage: {
            code: "&#128134;",
            name_en: "Person Getting Massage",
            name_ru: "Человек, которому делают массаж",
            name_zh: "按摩的人"
          },
          man_getting_massage: {
            code: "&#128134;&#8205;&#9794;&#65039;",
            name_en: "Man Getting Massage",
            name_ru: "Мужчина, которому делают массаж",
            name_zh: "按摩的男人"
          },
          woman_getting_massage: {
            code: "&#128134;&#8205;&#9792;&#65039;",
            name_en: "Woman Getting Massage",
            name_ru: "Женщина, которой делают массаж",
            name_zh: "按摩的女人"
          },
          person_getting_haircut: {
            code: "&#128135;",
            name_en: "Person Getting Haircut",
            name_ru: "Человек, которого стригут",
            name_zh: "理发的人"
          },
          man_getting_haircut: {
            code: "&#128135;&#8205;&#9794;&#65039;",
            name_en: "Man Getting Haircut",
            name_ru: "Мужчина, которого стригут",
            name_zh: "理发的男人"
          },
          woman_getting_haircut: {
            code: "&#128135;&#8205;&#9792;&#65039;",
            name_en: "Woman Getting Haircut",
            name_ru: "Женщина, которую стригут",
            name_zh: "理发的女人"
          },
          person_walking: {
            code: "&#128694;",
            name_en: "Person Walking",
            name_ru: "Человек, идущий пешком",
            name_zh: "行人的人"
          },
          man_walking: {
            code: "&#128694;&#8205;&#9794;&#65039;",
            name_en: "Man Walking",
            name_ru: "Мужчина, идущий пешком",
            name_zh: "行人的男人"
          },
          woman_walking: {
            code: "&#128694;&#8205;&#9792;&#65039;",
            name_en: "Woman Walking",
            name_ru: "Женщина, идущая пешком",
            name_zh: "行人的女人"
          },
          person_running: {
            code: "&#127939;",
            name_en: "Person Running",
            name_ru: "Человек, бегущий",
            name_zh: "跑步的人"
          },
          man_running: {
            code: "&#127939;&#8205;&#9794;&#65039;",
            name_en: "Man Running",
            name_ru: "Бегущий мужчина",
            name_zh: "跑步的男人"
          },
          woman_running: {
            code: "&#127939;&#8205;&#9792;&#65039;",
            name_en: "Woman Running",
            name_ru: "Бегущая женщина",
            name_zh: "跑步的女人"
          },
          woman_dancing: {
            code: "&#128131;",
            name_en: "Woman Dancing",
            name_ru: "Танцующая женщина",
            name_zh: "跳舞的女人"
          },
          man_dancing: {
            code: "&#128378;",
            name_en: "Man Dancing",
            name_ru: "Танцующий мужчина",
            name_zh: "跳舞的男人"
          },
          man_in_business_suit_levitating: {
            code: "&#128372;",
            name_en: "Man in Suit Levitating",
            name_ru: "Мужчина в костюме, парящий",
            name_zh: "西装革履的人"
          },
          people_with_bunny_ears: {
            code: "&#128111;",
            name_en: "People with Bunny Ears",
            name_ru: "Люди с ушками кролика",
            name_zh: "戴兔耳朵的人"
          },
          men_with_bunny_ears: {
            code: "&#128111;&#8205;&#9794;&#65039;",
            name_en: "Men with Bunny Ears",
            name_ru: "Мужчины с кроличьими ушками",
            name_zh: "戴兔耳朵的男人"
          },
          women_with_bunny_ears: {
            code: "&#128111;&#8205;&#9792;&#65039;",
            name_en: "Women with Bunny Ears",
            name_ru: "Женщины с кроличьими ушками",
            name_zh: "戴兔耳朵的女人"
          },
          person_in_steamy_room: {
            code: "&#129494;",
            name_en: "Person in Steamy Room",
            name_ru: "Человек в бане/парилке",
            name_zh: "蒸桑拿的人"
          },
          man_in_steamy_room: {
            code: "&#129494;&#8205;&#9794;&#65039;",
            name_en: "Man in Steamy Room",
            name_ru: "Мужчина в бане/парилке",
            name_zh: "蒸桑拿的男人"
          },
          woman_in_steamy_room: {
            code: "&#129494;&#8205;&#9792;&#65039;",
            name_en: "Woman in Steamy Room",
            name_ru: "Женщина в бане/парилке",
            name_zh: "蒸桑拿的女人"
          },
          person_climbing: {
            code: "&#129495;",
            name_en: "Person Climbing",
            name_ru: "Человек, занимающийся скалолазанием",
            name_zh: "攀爬的人"
          },
          man_climbing: {
            code: "&#129495;&#8205;&#9794;&#65039;",
            name_en: "Man Climbing",
            name_ru: "Мужчина-скалолаз",
            name_zh: "攀爬的男人"
          },
          woman_climbing: {
            code: "&#129495;&#8205;&#9792;&#65039;",
            name_en: "Woman Climbing",
            name_ru: "Женщина-скалолаз",
            name_zh: "攀爬的女人"
          },
          person_fencing: {
            code: "&#129338;",
            name_en: "Person Fencing",
            name_ru: "Человек (фехтование)",
            name_zh: "击剑的人"
          },
          horse_racing: {
            code: "&#127943;",
            name_en: "Horse Racing",
            name_ru: "Скачки (на лошадях)",
            name_zh: "赛马"
          },
          skier: {
            code: "&#9975;",
            name_en: "Skier",
            name_ru: "Лыжник",
            name_zh: "滑雪的人"
          },
          snowboarder: {
            code: "&#127938;",
            name_en: "Snowboarder",
            name_ru: "Сноубордист",
            name_zh: "滑雪板"
          },
          person_golfing: {
            code: "&#127948;",
            name_en: "Person Golfing",
            name_ru: "Человек, играющий в гольф",
            name_zh: "打高尔夫的人"
          },
          man_golfing: {
            code: "&#127948;&#65039;&#8205;&#9794;&#65039;",
            name_en: "Man Golfing",
            name_ru: "Мужчина, играющий в гольф",
            name_zh: "打高尔夫的男人"
          },
          woman_golfing: {
            code: "&#127948;&#65039;&#8205;&#9792;&#65039;",
            name_en: "Woman Golfing",
            name_ru: "Женщина, играющая в гольф",
            name_zh: "打高尔夫的女人"
          },
          person_surfing: {
            code: "&#127940;",
            name_en: "Person Surfing",
            name_ru: "Человек, занимающийся серфингом",
            name_zh: "冲浪的人"
          },
          man_surfing: {
            code: "&#127940;&#8205;&#9794;&#65039;",
            name_en: "Man Surfing",
            name_ru: "Мужчина-сёрфер",
            name_zh: "冲浪的男人"
          },
          woman_surfing: {
            code: "&#127940;&#8205;&#9792;&#65039;",
            name_en: "Woman Surfing",
            name_ru: "Женщина-сёрфер",
            name_zh: "冲浪的女人"
          },
          person_rowing_boat: {
            code: "&#128675;",
            name_en: "Person Rowing Boat",
            name_ru: "Человек в лодке (гребля)",
            name_zh: "划艇的人"
          },
          man_rowing_boat: {
            code: "&#128675;&#8205;&#9794;&#65039;",
            name_en: "Man Rowing Boat",
            name_ru: "Мужчина гребёт на лодке",
            name_zh: "划艇的男人"
          },
          woman_rowing_boat: {
            code: "&#128675;&#8205;&#9792;&#65039;",
            name_en: "Woman Rowing Boat",
            name_ru: "Женщина гребёт на лодке",
            name_zh: "划艇的女人"
          },
          person_swimming: {
            code: "&#127946;",
            name_en: "Person Swimming",
            name_ru: "Человек, плавающий",
            name_zh: "游泳的人"
          },
          man_swimming: {
            code: "&#127946;&#8205;&#9794;&#65039;",
            name_en: "Man Swimming",
            name_ru: "Мужчина, плавающий",
            name_zh: "游泳的男人"
          },
          woman_swimming: {
            code: "&#127946;&#8205;&#9792;&#65039;",
            name_en: "Woman Swimming",
            name_ru: "Женщина, плавающая",
            name_zh: "游泳的女人"
          },
          person_bouncing_ball: {
            code: "&#9977;",
            name_en: "Person Bouncing Ball",
            name_ru: "Человек (баскетбол)",
            name_zh: "拍球的人"
          },
          man_bouncing_ball: {
            code: "&#9977;&#65039;&#8205;&#9794;&#65039;",
            name_en: "Man Bouncing Ball",
            name_ru: "Мужчина, играющий в баскетбол",
            name_zh: "拍球的男人"
          },
          woman_bouncing_ball: {
            code: "&#9977;&#65039;&#8205;&#9792;&#65039;",
            name_en: "Woman Bouncing Ball",
            name_ru: "Женщина, играющая в баскетбол",
            name_zh: "拍球的女人"
          },
          person_lifting_weights: {
            code: "&#127947;",
            name_en: "Person Lifting Weights",
            name_ru: "Человек, поднимающий штангу",
            name_zh: "举重的人"
          },
          man_lifting_weights: {
            code: "&#127947;&#65039;&#8205;&#9794;&#65039;",
            name_en: "Man Lifting Weights",
            name_ru: "Мужчина, поднимающий штангу",
            name_zh: "举重的男人"
          },
          woman_lifting_weights: {
            code: "&#127947;&#65039;&#8205;&#9792;&#65039;",
            name_en: "Woman Lifting Weights",
            name_ru: "Женщина, поднимающая штангу",
            name_zh: "举重的女人"
          },
          person_biking: {
            code: "&#128692;",
            name_en: "Person Biking",
            name_ru: "Человек на велосипеде",
            name_zh: "骑自行车的人"
          },
          man_biking: {
            code: "&#128692;&#8205;&#9794;&#65039;",
            name_en: "Man Biking",
            name_ru: "Мужчина на велосипеде",
            name_zh: "骑自行车的男人"
          },
          woman_biking: {
            code: "&#128692;&#8205;&#9792;&#65039;",
            name_en: "Woman Biking",
            name_ru: "Женщина на велосипеде",
            name_zh: "骑自行车的女人"
          },
          person_mountain_biking: {
            code: "&#128693;",
            name_en: "Person Mountain Biking",
            name_ru: "Маунтинбайкер (неопределённый пол)",
            name_zh: "骑山地车的人"
          },
          man_mountain_biking: {
            code: "&#128693;&#8205;&#9794;&#65039;",
            name_en: "Man Mountain Biking",
            name_ru: "Мужчина-маунтинбайкер",
            name_zh: "骑山地车的男人"
          },
          woman_mountain_biking: {
            code: "&#128693;&#8205;&#9792;&#65039;",
            name_en: "Woman Mountain Biking",
            name_ru: "Женщина-маунтинбайкер",
            name_zh: "骑山地车的女人"
          },
          person_cartwheeling: {
            code: "&#129336;",
            name_en: "Person Cartwheeling",
            name_ru: "Человек, делающий колесо",
            name_zh: "侧手翻的人"
          },
          man_cartwheeling: {
            code: "&#129336;&#8205;&#9794;&#65039;",
            name_en: "Man Cartwheeling",
            name_ru: "Мужчина, делающий колесо",
            name_zh: "侧手翻的男人"
          },
          woman_cartwheeling: {
            code: "&#129336;&#8205;&#9792;&#65039;",
            name_en: "Woman Cartwheeling",
            name_ru: "Женщина, делающая колесо",
            name_zh: "侧手翻的女人"
          },
          people_wrestling: {
            code: "&#129340;",
            name_en: "People Wrestling",
            name_ru: "Люди, занимающиеся борьбой",
            name_zh: "摔跤的人"
          },
          men_wrestling: {
            code: "&#129340;&#8205;&#9794;&#65039;",
            name_en: "Men Wrestling",
            name_ru: "Мужчины, занимающиеся борьбой",
            name_zh: "摔跤的男人"
          },
          women_wrestling: {
            code: "&#129340;&#8205;&#9792;&#65039;",
            name_en: "Women Wrestling",
            name_ru: "Женщины, занимающиеся борьбой",
            name_zh: "摔跤的女人"
          },
          person_playing_water_polo: {
            code: "&#129341;",
            name_en: "Person Playing Water Polo",
            name_ru: "Человек, играющий в водное поло",
            name_zh: "玩水球的人"
          },
          man_playing_water_polo: {
            code: "&#129341;&#8205;&#9794;&#65039;",
            name_en: "Man Playing Water Polo",
            name_ru: "Мужчина, играющий в водное поло",
            name_zh: "玩水球的男人"
          },
          woman_playing_water_polo: {
            code: "&#129341;&#8205;&#9792;&#65039;",
            name_en: "Woman Playing Water Polo",
            name_ru: "Женщина, играющая в водное поло",
            name_zh: "玩水球的女人"
          },
          person_playing_handball: {
            code: "&#129342;",
            name_en: "Person Playing Handball",
            name_ru: "Человек, играющий в гандбол",
            name_zh: "玩手球的人"
          },
          man_playing_handball: {
            code: "&#129342;&#8205;&#9794;&#65039;",
            name_en: "Man Playing Handball",
            name_ru: "Мужчина, играющий в гандбол",
            name_zh: "玩手球的男人"
          },
          woman_playing_handball: {
            code: "&#129342;&#8205;&#9792;&#65039;",
            name_en: "Woman Playing Handball",
            name_ru: "Женщина, играющая в гандбол",
            name_zh: "玩手球的女人"
          },
          person_juggling: {
            code: "&#129337;",
            name_en: "Person Juggling",
            name_ru: "Человек, жонглирующий",
            name_zh: "抛接杂耍的人"
          },
          man_juggling: {
            code: "&#129337;&#8205;&#9794;&#65039;",
            name_en: "Man Juggling",
            name_ru: "Мужчина, жонглирующий",
            name_zh: "抛接杂耍的男人"
          },
          woman_juggling: {
            code: "&#129337;&#8205;&#9792;&#65039;",
            name_en: "Woman Juggling",
            name_ru: "Женщина, жонглирующая",
            name_zh: "抛接杂耍的女人"
          },
          person_in_lotus_position: {
            code: "&#129496;",
            name_en: "Person in Lotus Position",
            name_ru: "Человек в позе лотоса",
            name_zh: "盘腿的人"
          },
          man_in_lotus_position: {
            code: "&#129496;&#8205;&#9794;&#65039;",
            name_en: "Man in Lotus Position",
            name_ru: "Мужчина в позе лотоса",
            name_zh: "盘腿的男人"
          },
          woman_in_lotus_position: {
            code: "&#129496;&#8205;&#9792;&#65039;",
            name_en: "Woman in Lotus Position",
            name_ru: "Женщина в позе лотоса",
            name_zh: "盘腿的女人"
          },
          person_taking_bath: {
            code: "&#128704;",
            name_en: "Person Taking Bath",
            name_ru: "Человек, принимающий ванну",
            name_zh: "洗澡的人"
          },
          person_in_bed: {
            code: "&#128716;",
            name_en: "Person in Bed",
            name_ru: "Человек в кровати",
            name_zh: "躺在床上的人"
          },
          women_holding_hands: {
            code: "&#128109;",
            name_en: "Two Women Holding Hands",
            name_ru: "Две женщины, держась за руки",
            name_zh: "手拉手的两个女人"
          },
          woman_and_man_holding_hands: {
            code: "&#128107;",
            name_en: "Woman and Man Holding Hands",
            name_ru: "Женщина и мужчина, держась за руки",
            name_zh: "手拉手的男人和女人"
          },
          men_holding_hands: {
            code: "&#128108;",
            name_en: "Two Men Holding Hands",
            name_ru: "Двое мужчин, держась за руки",
            name_zh: "手拉手的两个男人"
          },
          kiss: {
            code: "&#128143;",
            name_en: "Kiss (Couple)",
            name_ru: "Поцелуй (пара)",
            name_zh: "亲吻"
          },
          kiss_woman_man: {
            code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128139;&#8205;&#128104;",
            name_en: "Kiss Woman Man",
            name_ru: "Поцелуй (женщина и мужчина)",
            name_zh: "亲吻：女人和男人"
          },
          kiss_man_man: {
            code: "&#128104;&#8205;&#10084;&#65039;&#8205;&#128139;&#8205;&#128104;",
            name_en: "Kiss Man Man",
            name_ru: "Поцелуй (мужчина и мужчина)",
            name_zh: "亲吻：男人和男人"
          },
          kiss_woman_woman: {
            code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128139;&#8205;&#128105;",
            name_en: "Kiss Woman Woman",
            name_ru: "Поцелуй (женщина и женщина)",
            name_zh: "亲吻：女人和女人"
          },
          couple_with_heart: {
            code: "&#128145;",
            name_en: "Couple with Heart",
            name_ru: "Пара с сердцем",
            name_zh: "情侣"
          },
          couple_with_heart_woman_man: {
            code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128104;",
            name_en: "Couple Woman Man",
            name_ru: "Пара (женщина и мужчина)",
            name_zh: "情侣：女人和男人"
          },
          couple_with_heart_man_man: {
            code: "&#128104;&#8205;&#10084;&#65039;&#8205;&#128104;",
            name_en: "Couple Man Man",
            name_ru: "Пара (мужчина и мужчина)",
            name_zh: "情侣：男人和男人"
          },
          couple_with_heart_woman_woman: {
            code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128105;",
            name_en: "Couple Woman Woman",
            name_ru: "Пара (женщина и женщина)",
            name_zh: "情侣：女人和女人"
          },
          family: {
            code: "&#128106;",
            name_en: "Family",
            name_ru: "Семья",
            name_zh: "家庭"
          },
          family_man_woman_boy: {
            code: "&#128104;&#8205;&#128105;&#8205;&#128102;",
            name_en: "Family (Man, Woman, Boy)",
            name_ru: "Семья (мужчина, женщина, мальчик)",
            name_zh: "家庭：男人、女人、男孩"
          },
          family_man_woman_girl: {
            code: "&#128104;&#8205;&#128105;&#8205;&#128103;",
            name_en: "Family (Man, Woman, Girl)",
            name_ru: "Семья (мужчина, женщина, девочка)",
            name_zh: "家庭：男人、女人、女孩"
          },
          family_man_woman_girl_boy: {
            code: "&#128104;&#8205;&#128105;&#8205;&#128103;&#8205;&#128102;",
            name_en: "Family (Man, Woman, Girl, Boy)",
            name_ru: "Семья (мужчина, женщина, девочка, мальчик)",
            name_zh: "家庭：男人、女人、女孩、男孩"
          },
          family_man_woman_boy_boy: {
            code: "&#128104;&#8205;&#128105;&#8205;&#128102;&#8205;&#128102;",
            name_en: "Family (Man, Woman, 2 Boys)",
            name_ru: "Семья (мужчина, женщина, двое мальчиков)",
            name_zh: "家庭：男人、女人、两个男孩"
          },
          family_man_woman_girl_girl: {
            code: "&#128104;&#8205;&#128105;&#8205;&#128103;&#8205;&#128103;",
            name_en: "Family (Man, Woman, 2 Girls)",
            name_ru: "Семья (мужчина, женщина, две девочки)",
            name_zh: "家庭：男人、女人、两个女孩"
          },
          family_man_man_boy: {
            code: "&#128104;&#8205;&#128104;&#8205;&#128102;",
            name_en: "Family (Man, Man, Boy)",
            name_ru: "Семья (два мужчины, мальчик)",
            name_zh: "家庭：男人、男人、男孩"
          },
          family_man_man_girl: {
            code: "&#128104;&#8205;&#128104;&#8205;&#128103;",
            name_en: "Family (Man, Man, Girl)",
            name_ru: "Семья (два мужчины, девочка)",
            name_zh: "家庭：男人、男人、女孩"
          },
          family_man_man_girl_boy: {
            code: "&#128104;&#8205;&#128104;&#8205;&#128103;&#8205;&#128102;",
            name_en: "Family (Man, Man, Girl, Boy)",
            name_ru: "Семья (два мужчины, девочка, мальчик)",
            name_zh: "家庭：男人、男人、女孩、男孩"
          },
          family_man_man_boy_boy: {
            code: "&#128104;&#8205;&#128104;&#8205;&#128102;&#8205;&#128102;",
            name_en: "Family (Man, Man, 2 Boys)",
            name_ru: "Семья (два мужчины, двое мальчиков)",
            name_zh: "家庭：男人、男人、两个男孩"
          },
          family_man_man_girl_girl: {
            code: "&#128104;&#8205;&#128104;&#8205;&#128103;&#8205;&#128103;",
            name_en: "Family (Man, Man, 2 Girls)",
            name_ru: "Семья (два мужчины, две девочки)",
            name_zh: "家庭：男人、男人、两个女孩"
          },
          family_woman_woman_boy: {
            code: "&#128105;&#8205;&#128105;&#8205;&#128102;",
            name_en: "Family (Woman, Woman, Boy)",
            name_ru: "Семья (две женщины, мальчик)",
            name_zh: "家庭：女人、女人、男孩"
          },
          family_woman_woman_girl: {
            code: "&#128105;&#8205;&#128105;&#8205;&#128103;",
            name_en: "Family (Woman, Woman, Girl)",
            name_ru: "Семья (две женщины, девочка)",
            name_zh: "家庭：女人、女人、女孩"
          },
          family_woman_woman_girl_boy: {
            code: "&#128105;&#8205;&#128105;&#8205;&#128103;&#8205;&#128102;",
            name_en: "Family (Woman, Woman, Girl, Boy)",
            name_ru: "Семья (две женщины, девочка, мальчик)",
            name_zh: "家庭：女人、女人、女孩、男孩"
          },
          family_woman_woman_boy_boy: {
            code: "&#128105;&#8205;&#128105;&#8205;&#128102;&#8205;&#128102;",
            name_en: "Family (Woman, Woman, 2 Boys)",
            name_ru: "Семья (две женщины, двое мальчиков)",
            name_zh: "家庭：女人、女人、两个男孩"
          },
          family_woman_woman_girl_girl: {
            code: "&#128105;&#8205;&#128105;&#8205;&#128103;&#8205;&#128103;",
            name_en: "Family (Woman, Woman, 2 Girls)",
            name_ru: "Семья (две женщины, две девочки)",
            name_zh: "家庭：女人、女人、两个女孩"
          },
          family_man_boy: {
            code: "&#128104;&#8205;&#128102;",
            name_en: "Family (Man, Boy)",
            name_ru: "Семья (мужчина, мальчик)",
            name_zh: "家庭：男人、男孩"
          },
          family_man_boy_boy: {
            code: "&#128104;&#8205;&#128102;&#8205;&#128102;",
            name_en: "Family (Man, 2 Boys)",
            name_ru: "Семья (мужчина, двое мальчиков)",
            name_zh: "家庭：男人、两个男孩"
          },
          family_man_girl: {
            code: "&#128104;&#8205;&#128103;",
            name_en: "Family (Man, Girl)",
            name_ru: "Семья (мужчина, девочка)",
            name_zh: "家庭：男人、女孩"
          },
          family_man_girl_boy: {
            code: "&#128104;&#8205;&#128103;&#8205;&#128102;",
            name_en: "Family (Man, Girl, Boy)",
            name_ru: "Семья (мужчина, девочка, мальчик)",
            name_zh: "家庭：男人、女孩、男孩"
          },
          family_man_girl_girl: {
            code: "&#128104;&#8205;&#128103;&#8205;&#128103;",
            name_en: "Family (Man, 2 Girls)",
            name_ru: "Семья (мужчина, две девочки)",
            name_zh: "家庭：男人、两个女孩"
          },
          family_woman_boy: {
            code: "&#128105;&#8205;&#128102;",
            name_en: "Family (Woman, Boy)",
            name_ru: "Семья (женщина, мальчик)",
            name_zh: "家庭：女人、男孩"
          },
          family_woman_boy_boy: {
            code: "&#128105;&#8205;&#128102;&#8205;&#128102;",
            name_en: "Family (Woman, 2 Boys)",
            name_ru: "Семья (женщина, двое мальчиков)",
            name_zh: "家庭：女人、两个男孩"
          },
          family_woman_girl: {
            code: "&#128105;&#8205;&#128103;",
            name_en: "Family (Woman, Girl)",
            name_ru: "Семья (женщина, девочка)",
            name_zh: "家庭：女人、女孩"
          },
          family_woman_girl_boy: {
            code: "&#128105;&#8205;&#128103;&#8205;&#128102;",
            name_en: "Family (Woman, Girl, Boy)",
            name_ru: "Семья (женщина, девочка, мальчик)",
            name_zh: "家庭：女人、女孩、男孩"
          },
          family_woman_girl_girl: {
            code: "&#128105;&#8205;&#128103;&#8205;&#128103;",
            name_en: "Family (Woman, 2 Girls)",
            name_ru: "Семья (женщина, две девочки)",
            name_zh: "家庭：女人、两个女孩"
          },
          speaking_head: {
            code: "&#128483;",
            name_en: "Speaking Head",
            name_ru: "Говорящая голова",
            name_zh: "说话"
          },
          bust_in_silhouette: {
            code: "&#128100;",
            name_en: "Bust in Silhouette",
            name_ru: "Силуэт человека",
            name_zh: "半身像"
          },
          busts_in_silhouette: {
            code: "&#128101;",
            name_en: "Busts in Silhouette",
            name_ru: "Силуэты двух людей",
            name_zh: "双半身像"
          }
        }
      },
      animals:{
        name_en: "Animals", 
        name_ru: "Животные",
        values:{
          monkey_face: {
            code: "&#128053;",
            name_en: "Monkey Face",
            name_ru: "Морда обезьяны",
            name_zh: "猴头"
          },
          monkey: {
            code: "&#128018;",
            name_en: "Monkey",
            name_ru: "Обезьяна",
            name_zh: "猴子"
          },
          gorilla: {
            code: "&#129421;",
            name_en: "Gorilla",
            name_ru: "Горилла",
            name_zh: "大猩猩"
          },
          dog_face: {
            code: "&#128054;",
            name_en: "Dog Face",
            name_ru: "Морда собаки",
            name_zh: "狗脸"
          },
          dog: {
            code: "&#128021;",
            name_en: "Dog",
            name_ru: "Собака",
            name_zh: "狗"
          },
          poodle: {
            code: "&#128041;",
            name_en: "Poodle",
            name_ru: "Пудель",
            name_zh: "贵宾犬"
          },
          wolf: {
            code: "&#128058;",
            name_en: "Wolf",
            name_ru: "Волк",
            name_zh: "狼"
          },
          fox_face: {
            code: "&#129418;",
            name_en: "Fox Face",
            name_ru: "Морда лисы",
            name_zh: "狐狸"
          },
          raccoon: {
            code: "&#129437;",
            name_en: "Raccoon",
            name_ru: "Енот",
            name_zh: "浣熊"
          },
          cat_face: {
            code: "&#128049;",
            name_en: "Cat Face",
            name_ru: "Морда кошки",
            name_zh: "猫脸"
          },
          cat: {
            code: "&#128008;",
            name_en: "Cat",
            name_ru: "Кошка",
            name_zh: "猫"
          },
          lion: {
            code: "&#129409;",
            name_en: "Lion",
            name_ru: "Лев",
            name_zh: "狮子"
          },
          tiger_face: {
            code: "&#128047;",
            name_en: "Tiger Face",
            name_ru: "Морда тигра",
            name_zh: "老虎头"
          },
          tiger: {
            code: "&#128005;",
            name_en: "Tiger",
            name_ru: "Тигр",
            name_zh: "老虎"
          },
          leopard: {
            code: "&#128006;",
            name_en: "Leopard",
            name_ru: "Леопард",
            name_zh: "豹子"
          },
          horse_face: {
            code: "&#128052;",
            name_en: "Horse Face",
            name_ru: "Морда лошади",
            name_zh: "马头"
          },
          horse: {
            code: "&#128014;",
            name_en: "Horse",
            name_ru: "Лошадь",
            name_zh: "马"
          },
          unicorn_face: {
            code: "&#129412;",
            name_en: "Unicorn Face",
            name_ru: "Морда единорога",
            name_zh: "独角兽"
          },
          zebra: {
            code: "&#129427;",
            name_en: "Zebra",
            name_ru: "Зебра",
            name_zh: "斑马"
          },
          deer: {
            code: "&#129420;",
            name_en: "Deer",
            name_ru: "Олень",
            name_zh: "鹿"
          },
          cow_face: {
            code: "&#128046;",
            name_en: "Cow Face",
            name_ru: "Морда коровы",
            name_zh: "奶牛头"
          },
          ox: {
            code: "&#128002;",
            name_en: "Ox",
            name_ru: "Бык (вол)",
            name_zh: "公牛"
          },
          water_buffalo: {
            code: "&#128003;",
            name_en: "Water Buffalo",
            name_ru: "Водяной буйвол",
            name_zh: "水牛"
          },
          cow: {
            code: "&#128004;",
            name_en: "Cow",
            name_ru: "Корова",
            name_zh: "奶牛"
          },
          pig_face: {
            code: "&#128055;",
            name_en: "Pig Face",
            name_ru: "Морда свиньи",
            name_zh: "猪头"
          },
          pig: {
            code: "&#128022;",
            name_en: "Pig",
            name_ru: "Свинья",
            name_zh: "猪"
          },
          boar: {
            code: "&#128023;",
            name_en: "Boar",
            name_ru: "Кабан",
            name_zh: "野猪"
          },
          pig_nose: {
            code: "&#128061;",
            name_en: "Pig Nose",
            name_ru: "Пятачок (нос свиньи)",
            name_zh: "猪鼻子"
          },
          ram: {
            code: "&#128015;",
            name_en: "Ram",
            name_ru: "Баран",
            name_zh: "公羊"
          },
          ewe: {
            code: "&#128017;",
            name_en: "Ewe",
            name_ru: "Овца",
            name_zh: "母羊"
          },
          goat: {
            code: "&#128016;",
            name_en: "Goat",
            name_ru: "Коза",
            name_zh: "山羊"
          },
          camel: {
            code: "&#128042;",
            name_en: "Camel",
            name_ru: "Одинокий верблюд",
            name_zh: "骆驼"
          },
          two_hump_camel: {
            code: "&#128043;",
            name_en: "Two-Hump Camel",
            name_ru: "Двугорбый верблюд",
            name_zh: "双峰骆驼"
          },
          llama: {
            code: "&#129433;",
            name_en: "Llama",
            name_ru: "Лама",
            name_zh: "美洲驼"
          },
          giraffe: {
            code: "&#129426;",
            name_en: "Giraffe",
            name_ru: "Жираф",
            name_zh: "长颈鹿"
          },
          elephant: {
            code: "&#128024;",
            name_en: "Elephant",
            name_ru: "Слон",
            name_zh: "大象"
          },
          rhinoceros: {
            code: "&#129423;",
            name_en: "Rhinoceros",
            name_ru: "Носорог",
            name_zh: "犀牛"
          },
          hippopotamus: {
            code: "&#129435;",
            name_en: "Hippopotamus",
            name_ru: "Бегемот",
            name_zh: "河马"
          },
          mouse_face: {
            code: "&#128045;",
            name_en: "Mouse Face",
            name_ru: "Морда мыши",
            name_zh: "老鼠头"
          },
          mouse: {
            code: "&#128001;",
            name_en: "Mouse",
            name_ru: "Мышь",
            name_zh: "老鼠"
          },
          rat: {
            code: "&#128000;",
            name_en: "Rat",
            name_ru: "Крыса",
            name_zh: "耗子"
          },
          hamster_face: {
            code: "&#128057;",
            name_en: "Hamster Face",
            name_ru: "Морда хомячка",
            name_zh: "仓鼠"
          },
          rabbit_face: {
            code: "&#128048;",
            name_en: "Rabbit Face",
            name_ru: "Морда кролика",
            name_zh: "兔子头"
          },
          rabbit: {
            code: "&#128007;",
            name_en: "Rabbit",
            name_ru: "Кролик (заяц)",
            name_zh: "兔子"
          },
          chipmunk: {
            code: "&#128063;",
            name_en: "Chipmunk",
            name_ru: "Бурундук",
            name_zh: "松鼠"
          },
          hedgehog: {
            code: "&#129428;",
            name_en: "Hedgehog",
            name_ru: "Ёж",
            name_zh: "刺猬"
          },
          bat: {
            code: "&#129415;",
            name_en: "Bat",
            name_ru: "Летучая мышь",
            name_zh: "蝙蝠"
          },
          bear_face: {
            code: "&#128059;",
            name_en: "Bear Face",
            name_ru: "Морда медведя",
            name_zh: "熊"
          },
          koala: {
            code: "&#128040;",
            name_en: "Koala",
            name_ru: "Коала",
            name_zh: "考拉"
          },
          panda_face: {
            code: "&#128060;",
            name_en: "Panda Face",
            name_ru: "Морда панды",
            name_zh: "熊猫"
          },
          kangaroo: {
            code: "&#129432;",
            name_en: "Kangaroo",
            name_ru: "Кенгуру",
            name_zh: "袋鼠"
          },
          badger: {
            code: "&#129441;",
            name_en: "Badger",
            name_ru: "Барсук",
            name_zh: "獾"
          },
          paw_prints: {
            code: "&#128062;",
            name_en: "Paw Prints",
            name_ru: "Следы лап",
            name_zh: "爪印"
          },
          turkey: {
            code: "&#129411;",
            name_en: "Turkey",
            name_ru: "Индюк",
            name_zh: "火鸡"
          },
          chicken: {
            code: "&#128020;",
            name_en: "Chicken",
            name_ru: "Курица",
            name_zh: "鸡"
          },
          rooster: {
            code: "&#128019;",
            name_en: "Rooster",
            name_ru: "Петух",
            name_zh: "公鸡"
          },
          hatching_chick: {
            code: "&#128035;",
            name_en: "Hatching Chick",
            name_ru: "Вылупляющийся цыплёнок",
            name_zh: "小鸡破壳"
          },
          baby_chick: {
            code: "&#128036;",
            name_en: "Baby Chick",
            name_ru: "Маленький цыплёнок",
            name_zh: "小鸡"
          },
          front_facing_baby_chick: {
            code: "&#128037;",
            name_en: "Front-Facing Baby Chick",
            name_ru: "Цыплёнок (лицом вперёд)",
            name_zh: "正面朝向的小鸡"
          },
          bird: {
            code: "&#128038;",
            name_en: "Bird",
            name_ru: "Птица",
            name_zh: "鸟"
          },
          penguin: {
            code: "&#128039;",
            name_en: "Penguin",
            name_ru: "Пингвин",
            name_zh: "企鹅"
          },
          dove: {
            code: "&#128330;",
            name_en: "Dove",
            name_ru: "Голубь",
            name_zh: "鸽"
          },
          eagle: {
            code: "&#129413;",
            name_en: "Eagle",
            name_ru: "Орел",
            name_zh: "鹰"
          },
          duck: {
            code: "&#129414;",
            name_en: "Duck",
            name_ru: "Утка",
            name_zh: "鸭子"
          },
          swan: {
            code: "&#129442;",
            name_en: "Swan",
            name_ru: "Лебедь",
            name_zh: "天鹅"
          },
          owl: {
            code: "&#129417;",
            name_en: "Owl",
            name_ru: "Сова",
            name_zh: "猫头鹰"
          },
          peacock: {
            code: "&#129434;",
            name_en: "Peacock",
            name_ru: "Павлин",
            name_zh: "孔雀"
          },
          parrot: {
            code: "&#129436;",
            name_en: "Parrot",
            name_ru: "Попугай",
            name_zh: "鹦鹉"
          },
          frog_face: {
            code: "&#128056;",
            name_en: "Frog Face",
            name_ru: "Морда лягушки",
            name_zh: "青蛙"
          },
          crocodile: {
            code: "&#128010;",
            name_en: "Crocodile",
            name_ru: "Крокодил",
            name_zh: "鳄鱼"
          },
          turtle: {
            code: "&#128034;",
            name_en: "Turtle",
            name_ru: "Черепаха",
            name_zh: "乌龟"
          },
          lizard: {
            code: "&#129422;",
            name_en: "Lizard",
            name_ru: "Ящерица",
            name_zh: "蜥蜴"
          },
          snake: {
            code: "&#128013;",
            name_en: "Snake",
            name_ru: "Змея",
            name_zh: "蛇"
          },
          dragon_face: {
            code: "&#128050;",
            name_en: "Dragon Face",
            name_ru: "Морда дракона",
            name_zh: "龙头"
          },
          dragon: {
            code: "&#128009;",
            name_en: "Dragon",
            name_ru: "Дракон",
            name_zh: "龙"
          },
          sauropod: {
            code: "&#129429;",
            name_en: "Sauropod",
            name_ru: "Сауропод (дино)",
            name_zh: "蜥蜴类"
          },
          t_rex: {
            code: "&#129430;",
            name_en: "T-Rex",
            name_ru: "Тираннозавр",
            name_zh: "霸王龙"
          },
          spouting_whale: {
            code: "&#128051;",
            name_en: "Spouting Whale",
            name_ru: "Кит (бьющий фонтаном)",
            name_zh: "喷水的鲸"
          },
          whale: {
            code: "&#128011;",
            name_en: "Whale",
            name_ru: "Кит",
            name_zh: "鲸鱼"
          },
          dolphin: {
            code: "&#128044;",
            name_en: "Dolphin",
            name_ru: "Дельфин",
            name_zh: "海豚"
          },
          fish: {
            code: "&#128031;",
            name_en: "Fish",
            name_ru: "Рыба",
            name_zh: "鱼"
          },
          tropical_fish: {
            code: "&#128032;",
            name_en: "Tropical Fish",
            name_ru: "Тропическая рыба",
            name_zh: "热带鱼"
          },
          blowfish: {
            code: "&#128033;",
            name_en: "Blowfish",
            name_ru: "Рыба‑ёж",
            name_zh: "河豚"
          },
          shark: {
            code: "&#129416;",
            name_en: "Shark",
            name_ru: "Акула",
            name_zh: "鲨鱼"
          },
          octopus: {
            code: "&#128025;",
            name_en: "Octopus",
            name_ru: "Осьминог",
            name_zh: "章鱼"
          },
          spiral_shell: {
            code: "&#128026;",
            name_en: "Spiral Shell",
            name_ru: "Раковина (ракушка)",
            name_zh: "海螺"
          },
          snail: {
            code: "&#128012;",
            name_en: "Snail",
            name_ru: "Улитка",
            name_zh: "蜗牛"
          },
          butterfly: {
            code: "&#129419;",
            name_en: "Butterfly",
            name_ru: "Бабочка",
            name_zh: "蝴蝶"
          },
          bug: {
            code: "&#128027;",
            name_en: "Bug",
            name_ru: "Клоп (жук)",
            name_zh: "毛毛虫"
          },
          ant: {
            code: "&#128028;",
            name_en: "Ant",
            name_ru: "Муравей",
            name_zh: "蚂蚁"
          },
          honeybee: {
            code: "&#128029;",
            name_en: "Honeybee",
            name_ru: "Пчела",
            name_zh: "蜜蜂"
          },
          lady_beetle: {
            code: "&#128030;",
            name_en: "Lady Beetle",
            name_ru: "Божья коровка",
            name_zh: "瓢虫"
          },
          cricket: {
            code: "&#129431;",
            name_en: "Cricket",
            name_ru: "Сверчок",
            name_zh: "蟋蟀"
          },
          spider: {
            code: "&#128375;",
            name_en: "Spider",
            name_ru: "Паук",
            name_zh: "蜘蛛"
          },
          spider_web: {
            code: "&#128376;",
            name_en: "Spider Web",
            name_ru: "Паутина",
            name_zh: "蜘蛛网"
          },
          scorpion: {
            code: "&#129410;",
            name_en: "Scorpion",
            name_ru: "Скорпион",
            name_zh: "蝎子"
          },
          mosquito: {
            code: "&#129439;",
            name_en: "Mosquito",
            name_ru: "Комар",
            name_zh: "蚊子"
          },
          microbe: {
            code: "&#129440;",
            name_en: "Microbe",
            name_ru: "Микроб (бактерия/вирус)",
            name_zh: "微生物"
          }
        }
      },
      nature:{
        name_en:'Nature',
        name_ru:'Природа',
        values:{
          bouquet: {
            code: "&#128144;",
            name_en: "Bouquet",
            name_ru: "Букет",
            name_zh: "花束"
          },
          cherry_blossom: {
            code: "&#127800;",
            name_en: "Cherry Blossom",
            name_ru: "Сакура",
            name_zh: "樱花"
          },
          white_flower: {
            code: "&#128174;",
            name_en: "White Flower",
            name_ru: "Белый цветок (символ одобрения)",
            name_zh: "白花"
          },
          rosette: {
            code: "&#127989;",
            name_en: "Rosette",
            name_ru: "Розетка (эмблема)",
            name_zh: "圆形花饰"
          },
          rose: {
            code: "&#127801;",
            name_en: "Rose",
            name_ru: "Роза",
            name_zh: "玫瑰"
          },
          wilted_flower: {
            code: "&#129344;",
            name_en: "Wilted Flower",
            name_ru: "Завядший цветок",
            name_zh: "枯萎的花"
          },
          hibiscus: {
            code: "&#127802;",
            name_en: "Hibiscus",
            name_ru: "Гибискус",
            name_zh: "芙蓉"
          },
          sunflower: {
            code: "&#127803;",
            name_en: "Sunflower",
            name_ru: "Подсолнух",
            name_zh: "向日葵"
          },
          blossom: {
            code: "&#127804;",
            name_en: "Blossom",
            name_ru: "Цветение (цветок)",
            name_zh: "开花"
          },
          tulip: {
            code: "&#127799;",
            name_en: "Tulip",
            name_ru: "Тюльпан",
            name_zh: "郁金香"
          },
          seedling: {
            code: "&#127793;",
            name_en: "Seedling",
            name_ru: "Росток",
            name_zh: "幼苗"
          },
          evergreen_tree: {
            code: "&#127794;",
            name_en: "Evergreen Tree",
            name_ru: "Хвойное дерево",
            name_zh: "松树"
          },
          deciduous_tree: {
            code: "&#127795;",
            name_en: "Deciduous Tree",
            name_ru: "Лиственное дерево",
            name_zh: "落叶树"
          },
          palm_tree: {
            code: "&#127796;",
            name_en: "Palm Tree",
            name_ru: "Пальма",
            name_zh: "棕榈树"
          },
          cactus: {
            code: "&#127797;",
            name_en: "Cactus",
            name_ru: "Кактус",
            name_zh: "仙人掌"
          },
          sheaf_of_rice: {
            code: "&#127806;",
            name_en: "Sheaf of Rice",
            name_ru: "Сноп риса",
            name_zh: "稻子"
          },
          herb: {
            code: "&#127807;",
            name_en: "Herb",
            name_ru: "Трава (пряная)",
            name_zh: "药草"
          },
          shamrock: {
            code: "&#9752;",
            name_en: "Shamrock",
            name_ru: "Трилистник",
            name_zh: "三叶草"
          },
          four_leaf_clover: {
            code: "&#127808;",
            name_en: "Four Leaf Clover",
            name_ru: "Четырёхлистный клевер",
            name_zh: "四叶草"
          },
          maple_leaf: {
            code: "&#127809;",
            name_en: "Maple Leaf",
            name_ru: "Кленовый лист",
            name_zh: "枫叶"
          },
          fallen_leaf: {
            code: "&#127810;",
            name_en: "Fallen Leaf",
            name_ru: "Опавший лист",
            name_zh: "落叶"
          },
          leaf_fluttering_in_wind: {
            code: "&#127811;",
            name_en: "Leaf Fluttering in Wind",
            name_ru: "Лист, летящий по ветру",
            name_zh: "风吹叶落"
          }
        }
      },
      foods:{
        name_en:'Food and drinks',
        name_ru:'Еда и напитки',
        values:{
          grapes: {
            code: "&#127815;",
            name_en: "Grapes",
            name_ru: "Виноград",
            name_zh: "葡萄"
          },
          melon: {
            code: "&#127816;",
            name_en: "Melon",
            name_ru: "Дыня",
            name_zh: "甜瓜"
          },
          watermelon: {
            code: "&#127817;",
            name_en: "Watermelon",
            name_ru: "Арбуз",
            name_zh: "西瓜"
          },
          tangerine: {
            code: "&#127818;",
            name_en: "Tangerine",
            name_ru: "Мандарин",
            name_zh: "橘子"
          },
          lemon: {
            code: "&#127819;",
            name_en: "Lemon",
            name_ru: "Лимон",
            name_zh: "柠檬"
          },
          banana: {
            code: "&#127820;",
            name_en: "Banana",
            name_ru: "Банан",
            name_zh: "香蕉"
          },
          pineapple: {
            code: "&#127821;",
            name_en: "Pineapple",
            name_ru: "Ананас",
            name_zh: "菠萝"
          },
          mango: {
            code: "&#129389;",
            name_en: "Mango",
            name_ru: "Манго",
            name_zh: "芒果"
          },
          red_apple: {
            code: "&#127822;",
            name_en: "Red Apple",
            name_ru: "Красное яблоко",
            name_zh: "红苹果"
          },
          green_apple: {
            code: "&#127823;",
            name_en: "Green Apple",
            name_ru: "Зелёное яблоко",
            name_zh: "青苹果"
          },
          pear: {
            code: "&#127824;",
            name_en: "Pear",
            name_ru: "Груша",
            name_zh: "梨"
          },
          peach: {
            code: "&#127825;",
            name_en: "Peach",
            name_ru: "Персик",
            name_zh: "桃"
          },
          cherries: {
            code: "&#127826;",
            name_en: "Cherries",
            name_ru: "Вишня",
            name_zh: "樱桃"
          },
          strawberry: {
            code: "&#127827;",
            name_en: "Strawberry",
            name_ru: "Клубника",
            name_zh: "草莓"
          },
          kiwi_fruit: {
            code: "&#129373;",
            name_en: "Kiwi Fruit",
            name_ru: "Киви",
            name_zh: "猕猴桃"
          },
          tomato: {
            code: "&#127813;",
            name_en: "Tomato",
            name_ru: "Помидор",
            name_zh: "西红柿"
          },
          coconut: {
            code: "&#129381;",
            name_en: "Coconut",
            name_ru: "Кокос",
            name_zh: "椰子"
          },
          avocado: {
            code: "&#129361;",
            name_en: "Avocado",
            name_ru: "Авокадо",
            name_zh: "鳄梨"
          },
          eggplant: {
            code: "&#127814;",
            name_en: "Eggplant",
            name_ru: "Баклажан",
            name_zh: "茄子"
          },
          potato: {
            code: "&#129364;",
            name_en: "Potato",
            name_ru: "Картофель",
            name_zh: "土豆"
          },
          carrot: {
            code: "&#129365;",
            name_en: "Carrot",
            name_ru: "Морковь",
            name_zh: "胡萝卜"
          },
          ear_of_corn: {
            code: "&#127805;",
            name_en: "Ear of Corn",
            name_ru: "Кукуруза",
            name_zh: "玉米"
          },
          hot_pepper: {
            code: "&#127798;",
            name_en: "Hot Pepper",
            name_ru: "Острый перец",
            name_zh: "红辣椒"
          },
          cucumber: {
            code: "&#129362;",
            name_en: "Cucumber",
            name_ru: "Огурец",
            name_zh: "黄瓜"
          },
          leafy_green: {
            code: "&#129388;",
            name_en: "Leafy Green",
            name_ru: "Листовая зелень",
            name_zh: "绿叶蔬菜"
          },
          broccoli: {
            code: "&#129382;",
            name_en: "Broccoli",
            name_ru: "Брокколи",
            name_zh: "西兰花"
          },
          mushroom: {
            code: "&#127812;",
            name_en: "Mushroom",
            name_ru: "Гриб",
            name_zh: "蘑菇"
          },
          peanuts: {
            code: "&#129372;",
            name_en: "Peanuts",
            name_ru: "Арахис",
            name_zh: "花生"
          },
          chestnut: {
            code: "&#127792;",
            name_en: "Chestnut",
            name_ru: "Каштан",
            name_zh: "栗子"
          },
          bread: {
            code: "&#127838;",
            name_en: "Bread",
            name_ru: "Хлеб",
            name_zh: "面包片"
          },
          croissant: {
            code: "&#129360;",
            name_en: "Croissant",
            name_ru: "Круассан",
            name_zh: "羊角面包"
          },
          baguette_bread: {
            code: "&#129366;",
            name_en: "Baguette Bread",
            name_ru: "Багет",
            name_zh: "法式长棍面包"
          },
          pretzel: {
            code: "&#129384;",
            name_en: "Pretzel",
            name_ru: "Крендель",
            name_zh: "椒盐卷饼"
          },
          bagel: {
            code: "&#129391;",
            name_en: "Bagel",
            name_ru: "Бублик",
            name_zh: "面包圈"
          },
          pancakes: {
            code: "&#129374;",
            name_en: "Pancakes",
            name_ru: "Блины",
            name_zh: "烙饼"
          },
          cheese_wedge: {
            code: "&#129472;",
            name_en: "Cheese Wedge",
            name_ru: "Кусок сыра",
            name_zh: "芝士"
          },
          meat_on_bone: {
            code: "&#127830;",
            name_en: "Meat on Bone",
            name_ru: "Мясо на кости",
            name_zh: "排骨"
          },
          poultry_leg: {
            code: "&#127831;",
            name_en: "Poultry Leg",
            name_ru: "Куриная ножка",
            name_zh: "家禽的腿"
          },
          cut_of_meat: {
            code: "&#129385;",
            name_en: "Cut of Meat",
            name_ru: "Стейк",
            name_zh: "肉块"
          },
          bacon: {
            code: "&#129363;",
            name_en: "Bacon",
            name_ru: "Бекон",
            name_zh: "培根"
          },
          hamburger: {
            code: "&#127828;",
            name_en: "Hamburger",
            name_ru: "Гамбургер",
            name_zh: "汉堡"
          },
          french_fries: {
            code: "&#127839;",
            name_en: "French Fries",
            name_ru: "Картофель фри",
            name_zh: "薯条"
          },
          pizza: {
            code: "&#127829;",
            name_en: "Pizza",
            name_ru: "Пицца",
            name_zh: "披萨"
          },
          hotdog: {
            code: "&#127789;",
            name_en: "Hot Dog",
            name_ru: "Хот-дог",
            name_zh: "热狗"
          },
          sandwich: {
            code: "&#129386;",
            name_en: "Sandwich",
            name_ru: "Сэндвич",
            name_zh: "三明治"
          },
          taco: {
            code: "&#127790;",
            name_en: "Taco",
            name_ru: "Тако",
            name_zh: "墨西哥卷饼"
          },
          burrito: {
            code: "&#127791;",
            name_en: "Burrito",
            name_ru: "Буррито",
            name_zh: "墨西哥玉米煎饼"
          },
          stuffed_flatbread: {
            code: "&#129369;",
            name_en: "Stuffed Flatbread",
            name_ru: "Лепёшка с начинкой",
            name_zh: "夹心饼"
          },
          egg: {
            code: "&#129370;",
            name_en: "Egg",
            name_ru: "Яйцо",
            name_zh: "蛋"
          },
          cooking: {
            code: "&#127859;",
            name_en: "Cooking",
            name_ru: "Готовка (сковорода)",
            name_zh: "煎蛋"
          },
          shallow_pan_of_food: {
            code: "&#129368;",
            name_en: "Shallow Pan of Food",
            name_ru: "Паэлья / блюдо на сковороде",
            name_zh: "一锅食物"
          },
          pot_of_food: {
            code: "&#127858;",
            name_en: "Pot of Food",
            name_ru: "Кастрюля (еда)",
            name_zh: "一锅食物（深锅）"
          },
          bowl_with_spoon: {
            code: "&#129379;",
            name_en: "Bowl with Spoon",
            name_ru: "Миска с ложкой",
            name_zh: "碗勺"
          },
          green_salad: {
            code: "&#129367;",
            name_en: "Green Salad",
            name_ru: "Салат",
            name_zh: "绿色沙拉"
          },
          popcorn: {
            code: "&#127871;",
            name_en: "Popcorn",
            name_ru: "Попкорн",
            name_zh: "爆米花"
          },
          salt: {
            code: "&#129474;",
            name_en: "Salt",
            name_ru: "Соль",
            name_zh: "盐"
          },
          canned_food: {
            code: "&#129387;",
            name_en: "Canned Food",
            name_ru: "Консервы",
            name_zh: "罐头食品"
          },
          bento_box: {
            code: "&#127857;",
            name_en: "Bento Box",
            name_ru: "Бэнто",
            name_zh: "盒饭"
          },
          rice_cracker: {
            code: "&#127832;",
            name_en: "Rice Cracker",
            name_ru: "Рисовый крекер",
            name_zh: "米饼"
          },
          rice_ball: {
            code: "&#127833;",
            name_en: "Rice Ball",
            name_ru: "Онигири (рисовый шарик)",
            name_zh: "饭团"
          },
          cooked_rice: {
            code: "&#127834;",
            name_en: "Cooked Rice",
            name_ru: "Варёный рис",
            name_zh: "米饭"
          },
          curry_rice: {
            code: "&#127835;",
            name_en: "Curry Rice",
            name_ru: "Рис с карри",
            name_zh: "咖喱饭"
          },
          steaming_bowl: {
            code: "&#127836;",
            name_en: "Steaming Bowl",
            name_ru: "Миска лапши (пар)",
            name_zh: "面条"
          },
          spaghetti: {
            code: "&#127837;",
            name_en: "Spaghetti",
            name_ru: "Спагетти",
            name_zh: "意大利面"
          },
          roasted_sweet_potato: {
            code: "&#127840;",
            name_en: "Roasted Sweet Potato",
            name_ru: "Запечённый батат",
            name_zh: "烤红薯"
          },
          oden: {
            code: "&#127842;",
            name_en: "Oden",
            name_ru: "Оден (японский суп)",
            name_zh: "关东煮"
          },
          sushi: {
            code: "&#127843;",
            name_en: "Sushi",
            name_ru: "Суши",
            name_zh: "寿司"
          },
          fried_shrimp: {
            code: "&#127844;",
            name_en: "Fried Shrimp",
            name_ru: "Жареная креветка",
            name_zh: "天妇罗"
          },
          fish_cake_with_swirl: {
            code: "&#127845;",
            name_en: "Fish Cake with Swirl",
            name_ru: "Рыбная котлета с завитком (наруто)",
            name_zh: "鱼板"
          },
          moon_cake: {
            code: "&#129390;",
            name_en: "Moon Cake",
            name_ru: "Лунный пряник",
            name_zh: "月饼"
          },
          dango: {
            code: "&#127841;",
            name_en: "Dango",
            name_ru: "Данго (шарики из рисовой муки)",
            name_zh: "团子"
          },
          dumpling: {
            code: "&#129375;",
            name_en: "Dumpling",
            name_ru: "Пельмени / вареники",
            name_zh: "饺子"
          },
          fortune_cookie: {
            code: "&#129376;",
            name_en: "Fortune Cookie",
            name_ru: "Печенье с предсказанием",
            name_zh: "幸运饼干"
          },
          takeout_box: {
            code: "&#129377;",
            name_en: "Takeout Box",
            name_ru: "Коробочка навынос",
            name_zh: "外卖盒"
          },
          crab: {
            code: "&#129408;",
            name_en: "Crab",
            name_ru: "Краб",
            name_zh: "蟹"
          },
          lobster: {
            code: "&#129438;",
            name_en: "Lobster",
            name_ru: "Лобстер",
            name_zh: "龙虾"
          },
          shrimp: {
            code: "&#129424;",
            name_en: "Shrimp",
            name_ru: "Креветка",
            name_zh: "虾"
          },
          squid: {
            code: "&#129425;",
            name_en: "Squid",
            name_ru: "Кальмар",
            name_zh: "乌贼"
          },
          soft_ice_cream: {
            code: "&#127846;",
            name_en: "Soft Ice Cream",
            name_ru: "Мягкое мороженое",
            name_zh: "圆筒冰激凌"
          },
          shaved_ice: {
            code: "&#127847;",
            name_en: "Shaved Ice",
            name_ru: "Лёд (мелко тёртый)",
            name_zh: "刨冰"
          },
          ice_cream: {
            code: "&#127848;",
            name_en: "Ice Cream",
            name_ru: "Мороженое",
            name_zh: "冰淇淋"
          },
          doughnut: {
            code: "&#127849;",
            name_en: "Doughnut",
            name_ru: "Пончик",
            name_zh: "甜甜圈"
          },
          cookie: {
            code: "&#127850;",
            name_en: "Cookie",
            name_ru: "Печенье",
            name_zh: "饼干"
          },
          birthday_cake: {
            code: "&#127874;",
            name_en: "Birthday Cake",
            name_ru: "Именинный торт",
            name_zh: "生日蛋糕"
          },
          shortcake: {
            code: "&#127856;",
            name_en: "Shortcake",
            name_ru: "Шорткейк / пирожное",
            name_zh: "水果蛋糕"
          },
          cupcake: {
            code: "&#129473;",
            name_en: "Cupcake",
            name_ru: "Капкейк",
            name_zh: "纸杯蛋糕"
          },
          pie: {
            code: "&#129383;",
            name_en: "Pie",
            name_ru: "Пирог",
            name_zh: "派"
          },
          chocolate_bar: {
            code: "&#127851;",
            name_en: "Chocolate Bar",
            name_ru: "Шоколадка",
            name_zh: "巧克力棒"
          },
          candy: {
            code: "&#127852;",
            name_en: "Candy",
            name_ru: "Конфета",
            name_zh: "糖"
          },
          lollipop: {
            code: "&#127853;",
            name_en: "Lollipop",
            name_ru: "Леденец",
            name_zh: "棒棒糖"
          },
          custard: {
            code: "&#127854;",
            name_en: "Custard",
            name_ru: "Пудинг / заварной крем",
            name_zh: "奶黄"
          },
          honey_pot: {
            code: "&#127855;",
            name_en: "Honey Pot",
            name_ru: "Горшочек мёда",
            name_zh: "蜂蜜"
          },
          baby_bottle: {
            code: "&#127868;",
            name_en: "Baby Bottle",
            name_ru: "Детская бутылочка",
            name_zh: "奶瓶"
          },
          glass_of_milk: {
            code: "&#129371;",
            name_en: "Glass of Milk",
            name_ru: "Стакан молока",
            name_zh: "一杯奶"
          },
          hot_beverage: {
            code: "&#9749;",
            name_en: "Hot Beverage",
            name_ru: "Горячий напиток (чай/кофе)",
            name_zh: "热饮"
          },
          teacup_without_handle: {
            code: "&#127861;",
            name_en: "Teacup Without Handle",
            name_ru: "Чайная чашка без ручки",
            name_zh: "热茶"
          },
          sake: {
            code: "&#127862;",
            name_en: "Sake",
            name_ru: "Саке",
            name_zh: "清酒"
          },
          bottle_with_popping_cork: {
            code: "&#127870;",
            name_en: "Bottle with Popping Cork",
            name_ru: "Бутылка шампанского (хлопок)",
            name_zh: "开香槟"
          },
          wine_glass: {
            code: "&#127863;",
            name_en: "Wine Glass",
            name_ru: "Бокал вина",
            name_zh: "葡萄酒"
          },
          cocktail_glass: {
            code: "&#127864;",
            name_en: "Cocktail Glass",
            name_ru: "Бокал для коктейлей",
            name_zh: "鸡尾酒"
          },
          tropical_drink: {
            code: "&#127865;",
            name_en: "Tropical Drink",
            name_ru: "Тропический коктейль",
            name_zh: "热带水果饮料"
          },
          beer_mug: {
            code: "&#127866;",
            name_en: "Beer Mug",
            name_ru: "Кружка пива",
            name_zh: "啤酒"
          },
          clinking_beer_mugs: {
            code: "&#127867;",
            name_en: "Clinking Beer Mugs",
            name_ru: "Чокающиеся кружки пива",
            name_zh: "干杯"
          },
          clinking_glasses: {
            code: "&#129346;",
            name_en: "Clinking Glasses",
            name_ru: "Чокающиеся бокалы",
            name_zh: "碰杯"
          },
          tumbler_glass: {
            code: "&#129347;",
            name_en: "Tumbler Glass",
            name_ru: "Стакан (виски)",
            name_zh: "平底杯"
          },
          cup_with_straw: {
            code: "&#129380;",
            name_en: "Cup with Straw",
            name_ru: "Стакан с трубочкой",
            name_zh: "带吸管杯"
          },
          chopsticks: {
            code: "&#129378;",
            name_en: "Chopsticks",
            name_ru: "Палочки для еды",
            name_zh: "筷子"
          },
          fork_and_knife_with_plate: {
            code: "&#127869;",
            name_en: "Fork and Knife with Plate",
            name_ru: "Тарелка с вилкой и ножом",
            name_zh: "餐具"
          },
          fork_and_knife: {
            code: "&#127860;",
            name_en: "Fork and Knife",
            name_ru: "Вилка и нож",
            name_zh: "刀叉"
          },
          spoon: {
            code: "&#129348;",
            name_en: "Spoon",
            name_ru: "Ложка",
            name_zh: "勺子"
          },
          kitchen_knife: {
            code: "&#128298;",
            name_en: "Kitchen Knife",
            name_ru: "Кухонный нож",
            name_zh: "菜刀"
          },
          amphora: {
            code: "&#127994;",
            name_en: "Amphora",
            name_ru: "Амфора",
            name_zh: "双耳瓶"
          }
        }
      },
      travel:{
        name_en:'Places and travel',
        name_ru:'Места и путешествия',
        values:{
          earth_africa: {
            code: "&#127757;",
            name_en: "Globe Showing Europe-Africa",
            name_ru: "Земля, видна Европа и Африка",
            name_zh: "地球上的欧洲非洲"
          },
          earth_americas: {
            code: "&#127758;",
            name_en: "Globe Showing Americas",
            name_ru: "Земля, видны Америки",
            name_zh: "地球上的美洲"
          },
          earth_asia: {
            code: "&#127759;",
            name_en: "Globe Showing Asia-Australia",
            name_ru: "Земля, видны Азия и Австралия",
            name_zh: "地球上的亚洲澳洲"
          },
          globe_with_meridians: {
            code: "&#127760;",
            name_en: "Globe with Meridians",
            name_ru: "Глобус с меридианами",
            name_zh: "带经纬线的地球"
          },
          world_map: {
            code: "&#128506;",
            name_en: "World Map",
            name_ru: "Карта мира",
            name_zh: "世界地图"
          },
          map_of_japan: {
            code: "&#128510;",
            name_en: "Map of Japan",
            name_ru: "Карта Японии",
            name_zh: "日本地图"
          },
          compass: {
            code: "&#129517;",
            name_en: "Compass",
            name_ru: "Компас",
            name_zh: "指南针"
          },
          snow_capped_mountain: {
            code: "&#127956;",
            name_en: "Snow-Capped Mountain",
            name_ru: "Гора со снегом на вершине",
            name_zh: "雪山"
          },
          mountain: {
            code: "&#9968;",
            name_en: "Mountain",
            name_ru: "Гора",
            name_zh: "山"
          },
          volcano: {
            code: "&#127755;",
            name_en: "Volcano",
            name_ru: "Вулкан",
            name_zh: "火山"
          },
          mount_fuji: {
            code: "&#128507;",
            name_en: "Mount Fuji",
            name_ru: "Гора Фудзи",
            name_zh: "富士山"
          },
          camping: {
            code: "&#127957;",
            name_en: "Camping",
            name_ru: "Кемпинг",
            name_zh: "露营"
          },
          beach_with_umbrella: {
            code: "&#127958;",
            name_en: "Beach with Umbrella",
            name_ru: "Пляж с зонтиком",
            name_zh: "沙滩伞"
          },
          desert: {
            code: "&#127964;",
            name_en: "Desert",
            name_ru: "Пустыня",
            name_zh: "沙漠"
          },
          desert_island: {
            code: "&#127965;",
            name_en: "Desert Island",
            name_ru: "Необитаемый остров",
            name_zh: "无人荒岛"
          },
          national_park: {
            code: "&#127966;",
            name_en: "National Park",
            name_ru: "Национальный парк",
            name_zh: "国家公园"
          },
          stadium: {
            code: "&#127967;",
            name_en: "Stadium",
            name_ru: "Стадион",
            name_zh: "体育馆"
          },
          classical_building: {
            code: "&#127963;",
            name_en: "Classical Building",
            name_ru: "Классическое здание",
            name_zh: "古典建筑"
          },
          building_construction: {
            code: "&#127959;",
            name_en: "Building Construction",
            name_ru: "Строящееся здание",
            name_zh: "施工"
          },
          brick: {
            code: "&#129521;",
            name_en: "Brick",
            name_ru: "Кирпич",
            name_zh: "砖"
          },
          houses: {
            code: "&#127960;",
            name_en: "Houses",
            name_ru: "Ряд домов",
            name_zh: "房屋"
          },
          derelict_house: {
            code: "&#127962;",
            name_en: "Derelict House",
            name_ru: "Заброшенный дом",
            name_zh: "废墟"
          },
          house: {
            code: "&#127968;",
            name_en: "House",
            name_ru: "Дом",
            name_zh: "房子"
          },
          house_with_garden: {
            code: "&#127969;",
            name_en: "House with Garden",
            name_ru: "Дом с садом",
            name_zh: "别墅"
          },
          office_building: {
            code: "&#127970;",
            name_en: "Office Building",
            name_ru: "Офисное здание",
            name_zh: "办公楼"
          },
          japanese_post_office: {
            code: "&#127971;",
            name_en: "Japanese Post Office",
            name_ru: "Японское почтовое отделение",
            name_zh: "日本邮局"
          },
          post_office: {
            code: "&#127972;",
            name_en: "Post Office",
            name_ru: "Почта",
            name_zh: "邮局"
          },
          hospital: {
            code: "&#127973;",
            name_en: "Hospital",
            name_ru: "Больница",
            name_zh: "医院"
          },
          bank: {
            code: "&#127974;",
            name_en: "Bank",
            name_ru: "Банк",
            name_zh: "银行"
          },
          hotel: {
            code: "&#127976;",
            name_en: "Hotel",
            name_ru: "Отель",
            name_zh: "酒店"
          },
          love_hotel: {
            code: "&#127977;",
            name_en: "Love Hotel",
            name_ru: "Отель для влюблённых",
            name_zh: "情人酒店"
          },
          convenience_store: {
            code: "&#127978;",
            name_en: "Convenience Store",
            name_ru: "Магазинчик (24 часа)",
            name_zh: "便利店"
          },
          school: {
            code: "&#127979;",
            name_en: "School",
            name_ru: "Школа",
            name_zh: "学校"
          },
          department_store: {
            code: "&#127980;",
            name_en: "Department Store",
            name_ru: "Торговый центр",
            name_zh: "商店"
          },
          factory: {
            code: "&#127981;",
            name_en: "Factory",
            name_ru: "Фабрика (завод)",
            name_zh: "工厂"
          },
          japanese_castle: {
            code: "&#127983;",
            name_en: "Japanese Castle",
            name_ru: "Японский замок",
            name_zh: "日本城堡"
          },
          castle: {
            code: "&#127984;",
            name_en: "Castle",
            name_ru: "Замок",
            name_zh: "欧洲城堡"
          },
          wedding: {
            code: "&#128146;",
            name_en: "Wedding",
            name_ru: "Свадьба (часовня)",
            name_zh: "婚礼"
          },
          tokyo_tower: {
            code: "&#128508;",
            name_en: "Tokyo Tower",
            name_ru: "Токийская башня",
            name_zh: "东京塔"
          },
          statue_of_liberty: {
            code: "&#128509;",
            name_en: "Statue of Liberty",
            name_ru: "Статуя Свободы",
            name_zh: "自由女神像"
          },
          church: {
            code: "&#9962;",
            name_en: "Church",
            name_ru: "Церковь",
            name_zh: "教堂"
          },
          mosque: {
            code: "&#128332;",
            name_en: "Mosque",
            name_ru: "Мечеть",
            name_zh: "清真寺"
          },
          synagogue: {
            code: "&#128333;",
            name_en: "Synagogue",
            name_ru: "Синагога",
            name_zh: "犹太教堂"
          },
          shinto_shrine: {
            code: "&#9961;",
            name_en: "Shinto Shrine",
            name_ru: "Синтоистский храм (тории)",
            name_zh: "神社"
          },
          kaaba: {
            code: "&#128331;",
            name_en: "Kaaba",
            name_ru: "Кааба (Мекка)",
            name_zh: "克尔白"
          },
          fountain: {
            code: "&#9970;",
            name_en: "Fountain",
            name_ru: "Фонтан",
            name_zh: "喷泉"
          },
          tent: {
            code: "&#9978;",
            name_en: "Tent",
            name_ru: "Палатка",
            name_zh: "帐篷"
          },
          foggy: {
            code: "&#127745;",
            name_en: "Foggy",
            name_ru: "Туман",
            name_zh: "有雾"
          },
          night_with_stars: {
            code: "&#127747;",
            name_en: "Night with Stars",
            name_ru: "Ночь со звёздами",
            name_zh: "夜晚"
          },
          cityscape: {
            code: "&#127961;",
            name_en: "Cityscape",
            name_ru: "Городской пейзаж",
            name_zh: "城市风光"
          },
          sunrise_over_mountains: {
            code: "&#127748;",
            name_en: "Sunrise Over Mountains",
            name_ru: "Восход солнца над горами",
            name_zh: "山顶日出"
          },
          sunrise: {
            code: "&#127749;",
            name_en: "Sunrise",
            name_ru: "Восход солнца",
            name_zh: "日出"
          },
          city_sunset: {
            code: "&#127750;",
            name_en: "City Sunset",
            name_ru: "Закат в городе",
            name_zh: "城市黄昏"
          },
          city_sunrise: {
            code: "&#127751;",
            name_en: "City Sunrise",
            name_ru: "Рассвет в городе",
            name_zh: "日落"
          },
          bridge_at_night: {
            code: "&#127753;",
            name_en: "Bridge at Night",
            name_ru: "Мост ночью",
            name_zh: "夜幕下的桥"
          },
          hot_springs: {
            code: "&#9832;",
            name_en: "Hot Springs",
            name_ru: "Горячие источники",
            name_zh: "温泉"
          },
          milky_way: {
            code: "&#127756;",
            name_en: "Milky Way",
            name_ru: "Млечный Путь",
            name_zh: "银河"
          },
          carousel_horse: {
            code: "&#127904;",
            name_en: "Carousel Horse",
            name_ru: "Карусельная лошадка",
            name_zh: "旋转木马"
          },
          ferris_wheel: {
            code: "&#127905;",
            name_en: "Ferris Wheel",
            name_ru: "Колесо обозрения",
            name_zh: "摩天轮"
          },
          roller_coaster: {
            code: "&#127906;",
            name_en: "Roller Coaster",
            name_ru: "Американские горки",
            name_zh: "过山车"
          },
          barber_pole: {
            code: "&#128136;",
            name_en: "Barber Pole",
            name_ru: "Парикмахерский столб",
            name_zh: "理发店"
          },
          circus_tent: {
            code: "&#127914;",
            name_en: "Circus Tent",
            name_ru: "Цирковой шатёр",
            name_zh: "马戏团帐篷"
          },
          locomotive: {
            code: "&#128642;",
            name_en: "Locomotive",
            name_ru: "Паровоз",
            name_zh: "蒸汽火车"
          },
          railway_car: {
            code: "&#128643;",
            name_en: "Railway Car",
            name_ru: "Вагон",
            name_zh: "轨道车"
          },
          high_speed_train: {
            code: "&#128644;",
            name_en: "High-Speed Train",
            name_ru: "Скоростной поезд",
            name_zh: "高速列车"
          },
          bullet_train: {
            code: "&#128645;",
            name_en: "Bullet Train",
            name_ru: "Поезд-пуля (Синкансэн)",
            name_zh: "子弹头高速列车"
          },
          train: {
            code: "&#128646;",
            name_en: "Train",
            name_ru: "Поезд (электричка)",
            name_zh: "火车"
          },
          metro: {
            code: "&#128647;",
            name_en: "Metro",
            name_ru: "Метро",
            name_zh: "地铁"
          },
          light_rail: {
            code: "&#128648;",
            name_en: "Light Rail",
            name_ru: "Лёгкое метро / скоростной трамвай",
            name_zh: "轻轨"
          },
          station: {
            code: "&#128649;",
            name_en: "Station",
            name_ru: "Станция",
            name_zh: "车站"
          },
          tram: {
            code: "&#128650;",
            name_en: "Tram",
            name_ru: "Трамвай",
            name_zh: "有轨电车"
          },
          monorail: {
            code: "&#128669;",
            name_en: "Monorail",
            name_ru: "Монорельс",
            name_zh: "单轨"
          },
          mountain_railway: {
            code: "&#128670;",
            name_en: "Mountain Railway",
            name_ru: "Горная железная дорога",
            name_zh: "登山铁路"
          },
          tram_car: {
            code: "&#128651;",
            name_en: "Tram Car",
            name_ru: "Вагон трамвая",
            name_zh: "电车车厢"
          },
          bus: {
            code: "&#128652;",
            name_en: "Bus",
            name_ru: "Автобус",
            name_zh: "公交车"
          },
          oncoming_bus: {
            code: "&#128653;",
            name_en: "Oncoming Bus",
            name_ru: "Автобус (вид спереди)",
            name_zh: "迎面驶来的公交车"
          },
          trolleybus: {
            code: "&#128654;",
            name_en: "Trolleybus",
            name_ru: "Троллейбус",
            name_zh: "无轨电车"
          },
          minibus: {
            code: "&#128656;",
            name_en: "Minibus",
            name_ru: "Микроавтобус",
            name_zh: "小巴"
          },
          ambulance: {
            code: "&#128657;",
            name_en: "Ambulance",
            name_ru: "Скорая помощь",
            name_zh: "救护车"
          },
          fire_engine: {
            code: "&#128658;",
            name_en: "Fire Engine",
            name_ru: "Пожарная машина",
            name_zh: "消防车"
          },
          police_car: {
            code: "&#128659;",
            name_en: "Police Car",
            name_ru: "Полицейская машина",
            name_zh: "警车"
          },
          oncoming_police_car: {
            code: "&#128660;",
            name_en: "Oncoming Police Car",
            name_ru: "Полицейская машина (спереди)",
            name_zh: "迎面驶来的警车"
          },
          taxi: {
            code: "&#128661;",
            name_en: "Taxi",
            name_ru: "Такси",
            name_zh: "出租车"
          },
          oncoming_taxi: {
            code: "&#128662;",
            name_en: "Oncoming Taxi",
            name_ru: "Такси (спереди)",
            name_zh: "迎面驶来的出租车"
          },
          car: {
            code: "&#128663;",
            name_en: "Automobile",
            name_ru: "Легковой автомобиль",
            name_zh: "汽车"
          },
          oncoming_automobile: {
            code: "&#128664;",
            name_en: "Oncoming Automobile",
            name_ru: "Автомобиль (спереди)",
            name_zh: "迎面驶来的汽车"
          },
          sport_utility_vehicle: {
            code: "&#128665;",
            name_en: "Sport Utility Vehicle",
            name_ru: "Внедорожник (SUV)",
            name_zh: "运动型多用途车"
          },
          delivery_truck: {
            code: "&#128666;",
            name_en: "Delivery Truck",
            name_ru: "Грузовичок (доставка)",
            name_zh: "货车"
          },
          articulated_lorry: {
            code: "&#128667;",
            name_en: "Articulated Lorry",
            name_ru: "Фура / грузовик",
            name_zh: "铰接式卡车"
          },
          tractor: {
            code: "&#128668;",
            name_en: "Tractor",
            name_ru: "Трактор",
            name_zh: "拖拉机"
          },
          racing_car: {
            code: "&#127950;",
            name_en: "Racing Car",
            name_ru: "Гоночная машина (формула)",
            name_zh: "赛车"
          },
          motorcycle: {
            code: "&#127949;",
            name_en: "Motorcycle",
            name_ru: "Мотоцикл",
            name_zh: "摩托车"
          },
          motor_scooter: {
            code: "&#128757;",
            name_en: "Motor Scooter",
            name_ru: "Скутер",
            name_zh: "小型摩托车"
          },
          bicycle: {
            code: "&#128690;",
            name_en: "Bicycle",
            name_ru: "Велосипед",
            name_zh: "自行车"
          },
          kick_scooter: {
            code: "&#128756;",
            name_en: "Kick Scooter",
            name_ru: "Самокат",
            name_zh: "滑板车"
          },
          skateboard: {
            code: "&#128761;",
            name_en: "Skateboard",
            name_ru: "Скейтборд",
            name_zh: "滑板"
          },
          bus_stop: {
            code: "&#128655;",
            name_en: "Bus Stop",
            name_ru: "Остановка автобуса",
            name_zh: "公交车站"
          },
          motorway: {
            code: "&#128739;",
            name_en: "Motorway",
            name_ru: "Автомагистраль",
            name_zh: "高速公路"
          },
          railway_track: {
            code: "&#128740;",
            name_en: "Railway Track",
            name_ru: "Железнодорожные пути",
            name_zh: "铁轨"
          },
          oil_drum: {
            code: "&#128738;",
            name_en: "Oil Drum",
            name_ru: "Бочка нефти",
            name_zh: "油桶"
          },
          fuel_pump: {
            code: "&#9981;",
            name_en: "Fuel Pump",
            name_ru: "Топливная колонка",
            name_zh: "油泵"
          },
          police_car_light: {
            code: "&#128680;",
            name_en: "Police Car Light",
            name_ru: "Сигнал полиции (мигалка)",
            name_zh: "警车灯"
          },
          horizontal_traffic_light: {
            code: "&#128677;",
            name_en: "Horizontal Traffic Light",
            name_ru: "Светофор (горизонтальный)",
            name_zh: "横向的红绿灯"
          },
          vertical_traffic_light: {
            code: "&#128678;",
            name_en: "Vertical Traffic Light",
            name_ru: "Светофор (вертикальный)",
            name_zh: "纵向的红绿灯"
          },
          stop_sign: {
            code: "&#128721;",
            name_en: "Stop Sign",
            name_ru: "Знак «Стоп»",
            name_zh: "停止标志"
          },
          construction: {
            code: "&#128679;",
            name_en: "Construction",
            name_ru: "Дорожные работы",
            name_zh: "路障"
          },
          anchor: {
            code: "&#9875;",
            name_en: "Anchor",
            name_ru: "Якорь",
            name_zh: "锚"
          },
          sailboat: {
            code: "&#9973;",
            name_en: "Sailboat",
            name_ru: "Парусная лодка",
            name_zh: "帆船"
          },
          canoe: {
            code: "&#128758;",
            name_en: "Canoe",
            name_ru: "Каноэ",
            name_zh: "独木舟"
          },
          speedboat: {
            code: "&#128676;",
            name_en: "Speedboat",
            name_ru: "Катер (скоростная лодка)",
            name_zh: "快艇"
          },
          passenger_ship: {
            code: "&#128755;",
            name_en: "Passenger Ship",
            name_ru: "Пассажирский корабль",
            name_zh: "客轮"
          },
          ferry: {
            code: "&#9972;",
            name_en: "Ferry",
            name_ru: "Паром",
            name_zh: "渡轮"
          },
          motor_boat: {
            code: "&#128741;",
            name_en: "Motor Boat",
            name_ru: "Моторная лодка",
            name_zh: "摩托艇"
          },
          ship: {
            code: "&#128674;",
            name_en: "Ship",
            name_ru: "Корабль",
            name_zh: "船"
          },
          airplane: {
            code: "&#9992;",
            name_en: "Airplane",
            name_ru: "Самолёт",
            name_zh: "飞机"
          },
          small_airplane: {
            code: "&#128745;",
            name_en: "Small Airplane",
            name_ru: "Небольшой самолёт",
            name_zh: "小型飞机"
          },
          airplane_departure: {
            code: "&#128747;",
            name_en: "Airplane Departure",
            name_ru: "Самолёт на взлёте",
            name_zh: "航班起飞"
          },
          airplane_arriving: {
            code: "&#128748;",
            name_en: "Airplane Arriving",
            name_ru: "Самолёт на посадке",
            name_zh: "航班降落"
          },
          seat: {
            code: "&#128186;",
            name_en: "Seat",
            name_ru: "Сидение",
            name_zh: "座位"
          },
          helicopter: {
            code: "&#128641;",
            name_en: "Helicopter",
            name_ru: "Вертолёт",
            name_zh: "直升机"
          },
          suspension_railway: {
            code: "&#128671;",
            name_en: "Suspension Railway",
            name_ru: "Подвесная железная дорога",
            name_zh: "空中轨道"
          },
          mountain_cableway: {
            code: "&#128672;",
            name_en: "Mountain Cableway",
            name_ru: "Горная канатная дорога",
            name_zh: "索道"
          },
          aerial_tramway: {
            code: "&#128673;",
            name_en: "Aerial Tramway",
            name_ru: "Воздушный трамвай (канатка)",
            name_zh: "缆车"
          },
          satellite: {
            code: "&#128752;",
            name_en: "Satellite",
            name_ru: "Спутник",
            name_zh: "卫星"
          },
          rocket: {
            code: "&#128640;",
            name_en: "Rocket",
            name_ru: "Ракета",
            name_zh: "火箭"
          },
          flying_saucer: {
            code: "&#128760;",
            name_en: "Flying Saucer",
            name_ru: "Летающая тарелка",
            name_zh: "飞碟"
          },
          bellhop_bell: {
            code: "&#128718;",
            name_en: "Bellhop Bell",
            name_ru: "Звонок (в отеле)",
            name_zh: "服务铃"
          },
          luggage: {
            code: "&#129523;",
            name_en: "Luggage",
            name_ru: "Багаж",
            name_zh: "行李"
          },
          hourglass_done: {
            code: "&#8987;",
            name_en: "Hourglass Done",
            name_ru: "Песочные часы (прошло)",
            name_zh: "沙漏"
          },
          hourglass_not_done: {
            code: "&#9203;",
            name_en: "Hourglass Not Done",
            name_ru: "Песочные часы (идёт)",
            name_zh: "流沙的沙漏"
          },
          watch: {
            code: "&#8986;",
            name_en: "Watch",
            name_ru: "Наручные часы",
            name_zh: "手表"
          },
          alarm_clock: {
            code: "&#9200;",
            name_en: "Alarm Clock",
            name_ru: "Будильник",
            name_zh: "闹钟"
          },
          stopwatch: {
            code: "&#9201;",
            name_en: "Stopwatch",
            name_ru: "Секундомер",
            name_zh: "秒表"
          },
          timer_clock: {
            code: "&#9202;",
            name_en: "Timer Clock",
            name_ru: "Таймер",
            name_zh: "定时器"
          },
          mantelpiece_clock: {
            code: "&#128368;",
            name_en: "Mantelpiece Clock",
            name_ru: "Часы на каминной полке",
            name_zh: "座钟"
          },
          twelve_o_clock: {
            code: "&#128347;",
            name_en: "Twelve O’Clock",
            name_ru: "12:00",
            name_zh: "十二点"
          },
          twelve_thirty: {
            code: "&#128359;",
            name_en: "Twelve-Thirty",
            name_ru: "12:30",
            name_zh: "十二点半"
          },
          one_o_clock: {
            code: "&#128336;",
            name_en: "One O’Clock",
            name_ru: "1:00",
            name_zh: "一点"
          },
          one_thirty: {
            code: "&#128348;",
            name_en: "One-Thirty",
            name_ru: "1:30",
            name_zh: "一点半"
          },
          two_o_clock: {
            code: "&#128337;",
            name_en: "Two O’Clock",
            name_ru: "2:00",
            name_zh: "二点"
          },
          two_thirty: {
            code: "&#128349;",
            name_en: "Two-Thirty",
            name_ru: "2:30",
            name_zh: "二点半"
          },
          three_o_clock: {
            code: "&#128338;",
            name_en: "Three O’Clock",
            name_ru: "3:00",
            name_zh: "三点"
          },
          three_thirty: {
            code: "&#128350;",
            name_en: "Three-Thirty",
            name_ru: "3:30",
            name_zh: "三点半"
          },
          four_o_clock: {
            code: "&#128339;",
            name_en: "Four O’Clock",
            name_ru: "4:00",
            name_zh: "四点"
          },
          four_thirty: {
            code: "&#128351;",
            name_en: "Four-Thirty",
            name_ru: "4:30",
            name_zh: "四点半"
          },
          five_o_clock: {
            code: "&#128340;",
            name_en: "Five O’Clock",
            name_ru: "5:00",
            name_zh: "五点"
          },
          five_thirty: {
            code: "&#128352;",
            name_en: "Five-Thirty",
            name_ru: "5:30",
            name_zh: "五点半"
          },
          six_o_clock: {
            code: "&#128341;",
            name_en: "Six O’Clock",
            name_ru: "6:00",
            name_zh: "六点"
          },
          six_thirty: {
            code: "&#128353;",
            name_en: "Six-Thirty",
            name_ru: "6:30",
            name_zh: "六点半"
          },
          seven_o_clock: {
            code: "&#128342;",
            name_en: "Seven O’Clock",
            name_ru: "7:00",
            name_zh: "七点"
          },
          seven_thirty: {
            code: "&#128354;",
            name_en: "Seven-Thirty",
            name_ru: "7:30",
            name_zh: "七点半"
          },
          eight_o_clock: {
            code: "&#128343;",
            name_en: "Eight O’Clock",
            name_ru: "8:00",
            name_zh: "八点"
          },
          eight_thirty: {
            code: "&#128355;",
            name_en: "Eight-Thirty",
            name_ru: "8:30",
            name_zh: "八点半"
          },
          nine_o_clock: {
            code: "&#128344;",
            name_en: "Nine O’Clock",
            name_ru: "9:00",
            name_zh: "九点"
          },
          nine_thirty: {
            code: "&#128356;",
            name_en: "Nine-Thirty",
            name_ru: "9:30",
            name_zh: "九点半"
          },
          ten_o_clock: {
            code: "&#128345;",
            name_en: "Ten O’Clock",
            name_ru: "10:00",
            name_zh: "十点"
          },
          ten_thirty: {
            code: "&#128357;",
            name_en: "Ten-Thirty",
            name_ru: "10:30",
            name_zh: "十点半"
          },
          eleven_o_clock: {
            code: "&#128346;",
            name_en: "Eleven O’Clock",
            name_ru: "11:00",
            name_zh: "十一点"
          },
          eleven_thirty: {
            code: "&#128358;",
            name_en: "Eleven-Thirty",
            name_ru: "11:30",
            name_zh: "十一点半"
          },
          new_moon: {
            code: "&#127761;",
            name_en: "New Moon",
            name_ru: "Новая луна",
            name_zh: "朔月"
          },
          waxing_crescent_moon: {
            code: "&#127762;",
            name_en: "Waxing Crescent Moon",
            name_ru: "Растущий полумесяц",
            name_zh: "娥眉月"
          },
          first_quarter_moon: {
            code: "&#127763;",
            name_en: "First Quarter Moon",
            name_ru: "Первая четверть луны",
            name_zh: "上弦月"
          },
          waxing_gibbous_moon: {
            code: "&#127764;",
            name_en: "Waxing Gibbous Moon",
            name_ru: "Растущая луна (выпуклая)",
            name_zh: "盈凸月"
          },
          full_moon: {
            code: "&#127765;",
            name_en: "Full Moon",
            name_ru: "Полнолуние",
            name_zh: "满月"
          },
          waning_gibbous_moon: {
            code: "&#127766;",
            name_en: "Waning Gibbous Moon",
            name_ru: "Убывающая луна (выпуклая)",
            name_zh: "亏凸月"
          },
          last_quarter_moon: {
            code: "&#127767;",
            name_en: "Last Quarter Moon",
            name_ru: "Последняя четверть луны",
            name_zh: "下弦月"
          },
          waning_crescent_moon: {
            code: "&#127768;",
            name_en: "Waning Crescent Moon",
            name_ru: "Стареющий полумесяц",
            name_zh: "残月"
          },
          crescent_moon: {
            code: "&#127769;",
            name_en: "Crescent Moon",
            name_ru: "Полумесяц",
            name_zh: "弯月"
          },
          new_moon_face: {
            code: "&#127770;",
            name_en: "New Moon Face",
            name_ru: "Луна в новолуние (с лицом)",
            name_zh: "微笑的朔月"
          },
          first_quarter_moon_face: {
            code: "&#127771;",
            name_en: "First Quarter Moon Face",
            name_ru: "Луна в первую четверть (с лицом)",
            name_zh: "微笑的上弦月"
          },
          last_quarter_moon_face: {
            code: "&#127772;",
            name_en: "Last Quarter Moon Face",
            name_ru: "Луна в последнюю четверть (с лицом)",
            name_zh: "微笑的下弦月"
          },
          thermometer: {
            code: "&#127777;",
            name_en: "Thermometer",
            name_ru: "Термометр",
            name_zh: "温度计"
          },
          sun: {
            code: "&#9728;",
            name_en: "Sun",
            name_ru: "Солнце",
            name_zh: "太阳"
          },
          full_moon_face: {
            code: "&#127773;",
            name_en: "Full Moon Face",
            name_ru: "Полная луна (с лицом)",
            name_zh: "微笑的月亮"
          },
          sun_with_face: {
            code: "&#127774;",
            name_en: "Sun with Face",
            name_ru: "Солнце с лицом",
            name_zh: "微笑的太阳"
          },
          star: {
            code: "&#11088;",
            name_en: "Star",
            name_ru: "Звезда",
            name_zh: "白色中星"
          },
          glowing_star: {
            code: "&#127775;",
            name_en: "Glowing Star",
            name_ru: "Сверкающая звезда",
            name_zh: "闪亮的星星"
          },
          shooting_star: {
            code: "&#127776;",
            name_en: "Shooting Star",
            name_ru: "Падающая звезда",
            name_zh: "流星"
          },
          cloud: {
            code: "&#9729;",
            name_en: "Cloud",
            name_ru: "Облако",
            name_zh: "云"
          },
          sun_behind_cloud: {
            code: "&#9925;",
            name_en: "Sun Behind Cloud",
            name_ru: "Солнце за облаком",
            name_zh: "晴转多云"
          },
          cloud_with_lightning_and_rain: {
            code: "&#9928;",
            name_en: "Cloud with Lightning and Rain",
            name_ru: "Облако с молнией и дождём",
            name_zh: "雷阵雨"
          },
          sun_behind_small_cloud: {
            code: "&#127780;",
            name_en: "Sun Behind Small Cloud",
            name_ru: "Солнце за небольшим облаком",
            name_zh: "晴间多云"
          },
          sun_behind_large_cloud: {
            code: "&#127781;",
            name_en: "Sun Behind Large Cloud",
            name_ru: "Солнце за большим облаком",
            name_zh: "多云"
          },
          sun_behind_rain_cloud: {
            code: "&#127782;",
            name_en: "Sun Behind Rain Cloud",
            name_ru: "Солнце за дождевым облаком",
            name_zh: "晴转雨"
          },
          cloud_with_rain: {
            code: "&#127783;",
            name_en: "Cloud with Rain",
            name_ru: "Облако с дождём",
            name_zh: "下雨"
          },
          cloud_with_snow: {
            code: "&#127784;",
            name_en: "Cloud with Snow",
            name_ru: "Облако со снегом",
            name_zh: "下雪"
          },
          cloud_with_lightning: {
            code: "&#127785;",
            name_en: "Cloud with Lightning",
            name_ru: "Облако с молнией",
            name_zh: "打雷"
          },
          tornado: {
            code: "&#127786;",
            name_en: "Tornado",
            name_ru: "Торнадо",
            name_zh: "龙卷风"
          },
          fog: {
            code: "&#127787;",
            name_en: "Fog",
            name_ru: "Туман",
            name_zh: "雾"
          },
          wind_face: {
            code: "&#127788;",
            name_en: "Wind Face",
            name_ru: "Лицо ветра",
            name_zh: "风"
          },
          cyclone: {
            code: "&#127744;",
            name_en: "Cyclone",
            name_ru: "Циклон (закрученная туча)",
            name_zh: "台风"
          },
          rainbow: {
            code: "&#127752;",
            name_en: "Rainbow",
            name_ru: "Радуга",
            name_zh: "彩虹"
          },
          closed_umbrella: {
            code: "&#127746;",
            name_en: "Closed Umbrella",
            name_ru: "Закрытый зонт",
            name_zh: "收起的伞"
          },
          umbrella: {
            code: "&#9730;",
            name_en: "Umbrella",
            name_ru: "Зонтик",
            name_zh: "伞"
          },
          umbrella_with_rain_drops: {
            code: "&#9748;",
            name_en: "Umbrella with Rain Drops",
            name_ru: "Зонтик под дождём",
            name_zh: "带雨滴的伞"
          },
          umbrella_on_ground: {
            code: "&#9969;",
            name_en: "Umbrella on Ground",
            name_ru: "Зонт (на пляже)",
            name_zh: "阳伞"
          },
          high_voltage: {
            code: "&#9889;",
            name_en: "High Voltage",
            name_ru: "Молния (высокое напряжение)",
            name_zh: "高压"
          },
          snowflake: {
            code: "&#10052;",
            name_en: "Snowflake",
            name_ru: "Снежинка",
            name_zh: "雪花"
          },
          snowman: {
            code: "&#9731;",
            name_en: "Snowman",
            name_ru: "Снеговик",
            name_zh: "雪人"
          },
          snowman_without_snow: {
            code: "&#9924;",
            name_en: "Snowman Without Snow",
            name_ru: "Снеговик (без снега)",
            name_zh: "没有雪的雪人"
          },
          comet: {
            code: "&#9732;",
            name_en: "Comet",
            name_ru: "Комета",
            name_zh: "彗星"
          },
          fire: {
            code: "&#128293;",
            name_en: "Fire",
            name_ru: "Огонь",
            name_zh: "火焰"
          },
          droplet: {
            code: "&#128167;",
            name_en: "Droplet",
            name_ru: "Капля (воды)",
            name_zh: "水滴"
          },
          water_wave: {
            code: "&#127754;",
            name_en: "Water Wave",
            name_ru: "Морская волна",
            name_zh: "浪花"
          }
        }
      },
      holidays:{
        name_en:'Events and holidays',
        name_ru:'Мероприятия и праздники',
        values:{
          jack_o_lantern: {
            code: "&#127875;",
            name_en: "Jack-O'-Lantern",
            name_ru: "Светильник Джека (Тыква)",
            name_zh: "南瓜灯"
          },
          christmas_tree: {
            code: "&#127876;",
            name_en: "Christmas Tree",
            name_ru: "Рождественская ёлка",
            name_zh: "圣诞树"
          },
          fireworks: {
            code: "&#127878;",
            name_en: "Fireworks",
            name_ru: "Фейерверк",
            name_zh: "焰火"
          },
          sparkler: {
            code: "&#127879;",
            name_en: "Sparkler",
            name_ru: "Бенгальский огонь",
            name_zh: "烟花"
          },
          firecracker: {
            code: "&#129512;",
            name_en: "Firecracker",
            name_ru: "Петарда",
            name_zh: "爆竹"
          },
          sparkles: {
            code: "&#10024;",
            name_en: "Sparkles",
            name_ru: "Сияние (блёстки)",
            name_zh: "闪亮"
          },
          balloon: {
            code: "&#127880;",
            name_en: "Balloon",
            name_ru: "Воздушный шар",
            name_zh: "气球"
          },
          party_popper: {
            code: "&#127881;",
            name_en: "Party Popper",
            name_ru: "Хлопушка (вечеринка)",
            name_zh: "拉炮彩带"
          },
          confetti_ball: {
            code: "&#127882;",
            name_en: "Confetti Ball",
            name_ru: "Конфетти",
            name_zh: "五彩纸屑球"
          },
          tanabata_tree: {
            code: "&#127883;",
            name_en: "Tanabata Tree",
            name_ru: "Дерево Танабата",
            name_zh: "七夕树"
          },
          pine_decoration: {
            code: "&#127885;",
            name_en: "Pine Decoration",
            name_ru: "Украшение из веток сосны",
            name_zh: "门松"
          },
          japanese_dolls: {
            code: "&#127886;",
            name_en: "Japanese Dolls",
            name_ru: "Японские куклы (Хина)",
            name_zh: "日本人形"
          },
          carp_streamer: {
            code: "&#127887;",
            name_en: "Carp Streamer",
            name_ru: "Флажки в виде карпов",
            name_zh: "鲤鱼旗"
          },
          wind_chime: {
            code: "&#127888;",
            name_en: "Wind Chime",
            name_ru: "Колокольчик на ветру",
            name_zh: "风铃"
          },
          moon_viewing_ceremony: {
            code: "&#127889;",
            name_en: "Moon Viewing Ceremony",
            name_ru: "Любование луной (Цукими)",
            name_zh: "赏月"
          },
          red_envelope: {
            code: "&#129511;",
            name_en: "Red Envelope",
            name_ru: "Красный конверт (китайская традиция)",
            name_zh: "红包"
          },
          ribbon: {
            code: "&#127872;",
            name_en: "Ribbon",
            name_ru: "Ленточка",
            name_zh: "蝴蝶结"
          },
          wrapped_gift: {
            code: "&#127873;",
            name_en: "Wrapped Gift",
            name_ru: "Подарок (упакованный)",
            name_zh: "礼物"
          },
          reminder_ribbon: {
            code: "&#127895;",
            name_en: "Reminder Ribbon",
            name_ru: "Памятная лента",
            name_zh: "提示丝带"
          },
          admission_tickets: {
            code: "&#127903;",
            name_en: "Admission Tickets",
            name_ru: "Входные билеты",
            name_zh: "入场券"
          },
          ticket: {
            code: "&#127915;",
            name_en: "Ticket",
            name_ru: "Билет",
            name_zh: "票"
          },
          military_medal: {
            code: "&#127894;",
            name_en: "Military Medal",
            name_ru: "Военная медаль",
            name_zh: "军功章"
          },
          trophy: {
            code: "&#127942;",
            name_en: "Trophy",
            name_ru: "Кубок",
            name_zh: "奖杯"
          },
          sports_medal: {
            code: "&#127941;",
            name_en: "Sports Medal",
            name_ru: "Спортивная медаль",
            name_zh: "运动奖牌"
          },
          gold_medal: {
            code: "&#129351;",
            name_en: "1st Place Medal",
            name_ru: "Золотая медаль (1 место)",
            name_zh: "金牌"
          },
          silver_medal: {
            code: "&#129352;",
            name_en: "2nd Place Medal",
            name_ru: "Серебряная медаль (2 место)",
            name_zh: "银牌"
          },
          bronze_medal: {
            code: "&#129353;",
            name_en: "3rd Place Medal",
            name_ru: "Бронзовая медаль (3 место)",
            name_zh: "铜牌"
          },
        
          // 2. Спорт и игры
          soccer_ball: {
            code: "&#9917;",
            name_en: "Soccer Ball",
            name_ru: "Футбольный мяч",
            name_zh: "足球"
          },
          baseball: {
            code: "&#9918;",
            name_en: "Baseball",
            name_ru: "Бейсбольный мяч",
            name_zh: "棒球"
          },
          softball: {
            code: "&#129358;",
            name_en: "Softball",
            name_ru: "Софтбольный мяч",
            name_zh: "垒球"
          },
          basketball: {
            code: "&#127936;",
            name_en: "Basketball",
            name_ru: "Баскетбольный мяч",
            name_zh: "篮球"
          },
          volleyball: {
            code: "&#127952;",
            name_en: "Volleyball",
            name_ru: "Волейбольный мяч",
            name_zh: "排球"
          },
          american_football: {
            code: "&#127944;",
            name_en: "American Football",
            name_ru: "Американский футбол",
            name_zh: "美式橄榄球"
          },
          rugby_football: {
            code: "&#127945;",
            name_en: "Rugby Football",
            name_ru: "Регби",
            name_zh: "英式橄榄球"
          },
          tennis: {
            code: "&#127934;",
            name_en: "Tennis",
            name_ru: "Теннис",
            name_zh: "网球"
          },
          flying_disc: {
            code: "&#129359;",
            name_en: "Flying Disc",
            name_ru: "Летающий диск (Фрисби)",
            name_zh: "飞盘"
          },
          bowling: {
            code: "&#127923;",
            name_en: "Bowling",
            name_ru: "Боулинг",
            name_zh: "保龄球"
          },
          cricket_game: {
            code: "&#127951;",
            name_en: "Cricket Game",
            name_ru: "Крикет",
            name_zh: "板球"
          },
          field_hockey: {
            code: "&#127953;",
            name_en: "Field Hockey",
            name_ru: "Хоккей на траве",
            name_zh: "曲棍球"
          },
          ice_hockey: {
            code: "&#127954;",
            name_en: "Ice Hockey",
            name_ru: "Хоккей на льду",
            name_zh: "冰球"
          },
          lacrosse: {
            code: "&#129357;",
            name_en: "Lacrosse",
            name_ru: "Лакросс",
            name_zh: "长曲棍球"
          },
          ping_pong: {
            code: "&#127955;",
            name_en: "Ping Pong",
            name_ru: "Настольный теннис",
            name_zh: "乒乓球"
          },
          badminton: {
            code: "&#127992;",
            name_en: "Badminton",
            name_ru: "Бадминтон",
            name_zh: "羽毛球"
          },
          boxing_glove: {
            code: "&#129354;",
            name_en: "Boxing Glove",
            name_ru: "Боксёрская перчатка",
            name_zh: "拳击手套"
          },
          martial_arts_uniform: {
            code: "&#129355;",
            name_en: "Martial Arts Uniform",
            name_ru: "Кимоно / форма для боевых искусств",
            name_zh: "练武服"
          },
          goal_net: {
            code: "&#129349;",
            name_en: "Goal Net",
            name_ru: "Спортивные ворота (сетка)",
            name_zh: "球门"
          },
          flag_in_hole: {
            code: "&#9971;",
            name_en: "Flag in Hole",
            name_ru: "Лунка с флажком (гольф)",
            name_zh: "高尔夫球洞"
          },
          ice_skate: {
            code: "&#9976;",
            name_en: "Ice Skate",
            name_ru: "Конёк",
            name_zh: "滑冰"
          },
          fishing_pole: {
            code: "&#127907;",
            name_en: "Fishing Pole",
            name_ru: "Удочка",
            name_zh: "钓鱼竿"
          },
          running_shirt: {
            code: "&#127933;",
            name_en: "Running Shirt",
            name_ru: "Майка для бега (номера)",
            name_zh: "运动背心"
          },
          skis: {
            code: "&#127935;",
            name_en: "Skis",
            name_ru: "Лыжи",
            name_zh: "滑雪"
          },
          sled: {
            code: "&#128759;",
            name_en: "Sled",
            name_ru: "Санки",
            name_zh: "雪橇"
          },
          curling_stone: {
            code: "&#129356;",
            name_en: "Curling Stone",
            name_ru: "Керлинг (камень)",
            name_zh: "冰壶"
          },
          direct_hit: {
            code: "&#127919;",
            name_en: "Direct Hit",
            name_ru: "Дартс (точное попадание)",
            name_zh: "正中靶心的飞镖"
          },
          pool_8_ball: {
            code: "&#127921;",
            name_en: "Pool 8 Ball",
            name_ru: "Бильярдный шар 8",
            name_zh: "台球"
          },
          crystal_ball: {
            code: "&#128302;",
            name_en: "Crystal Ball",
            name_ru: "Хрустальный шар",
            name_zh: "水晶球"
          },
          nazar_amulet: {
            code: "&#129535;",
            name_en: "Nazar Amulet",
            name_ru: "Глаз Фатимы (амулет)",
            name_zh: "纳扎尔护身符"
          },
          video_game: {
            code: "&#127918;",
            name_en: "Video Game",
            name_ru: "Видеоигра (геймпад)",
            name_zh: "游戏手柄"
          },
          joystick: {
            code: "&#128377;",
            name_en: "Joystick",
            name_ru: "Джойстик",
            name_zh: "游戏操纵杆"
          },
          slot_machine: {
            code: "&#127920;",
            name_en: "Slot Machine",
            name_ru: "Игровой автомат",
            name_zh: "老虎机"
          },
          game_die: {
            code: "&#127922;",
            name_en: "Game Die",
            name_ru: "Кубик (кости)",
            name_zh: "骰子"
          },
          puzzle_piece: {
            code: "&#129513;",
            name_en: "Puzzle Piece",
            name_ru: "Пазл (деталь)",
            name_zh: "拼图"
          },
          teddy_bear: {
            code: "&#129528;",
            name_en: "Teddy Bear",
            name_ru: "Плюшевый мишка",
            name_zh: "泰迪熊"
          },
          spade_suit: {
            code: "&#9824;",
            name_en: "Spade Suit",
            name_ru: "Масть пик",
            name_zh: "黑桃"
          },
          heart_suit: {
            code: "&#9829;",
            name_en: "Heart Suit",
            name_ru: "Масть черв",
            name_zh: "红桃"
          },
          diamond_suit: {
            code: "&#9830;",
            name_en: "Diamond Suit",
            name_ru: "Масть бубен",
            name_zh: "方片"
          },
          club_suit: {
            code: "&#9827;",
            name_en: "Club Suit",
            name_ru: "Масть треф",
            name_zh: "梅花"
          },
          chess_pawn: {
            code: "&#9823;",
            name_en: "Chess Pawn",
            name_ru: "Шахматная пешка",
            name_zh: "兵"
          },
          joker: {
            code: "&#127183;",
            name_en: "Joker",
            name_ru: "Джокер",
            name_zh: "大小王"
          },
          mahjong_red_dragon: {
            code: "&#126980;",
            name_en: "Mahjong Red Dragon",
            name_ru: "Маджонг (Красный дракон)",
            name_zh: "红中"
          },
          flower_playing_cards: {
            code: "&#127924;",
            name_en: "Flower Playing Cards",
            name_ru: "Цветочные игральные карты (Ханафуда)",
            name_zh: "花札"
          },
          performing_arts: {
            code: "&#127917;",
            name_en: "Performing Arts",
            name_ru: "Театральное искусство (маски)",
            name_zh: "表演艺术"
          },
          framed_picture: {
            code: "&#128444;",
            name_en: "Framed Picture",
            name_ru: "Картина в рамке",
            name_zh: "带框的画"
          },
          artist_palette: {
            code: "&#127912;",
            name_en: "Artist Palette",
            name_ru: "Палитра художника",
            name_zh: "调色盘"
          },
          thread: {
            code: "&#129525;",
            name_en: "Thread",
            name_ru: "Нитка (катушка)",
            name_zh: "线"
          },
          yarn: {
            code: "&#129526;",
            name_en: "Yarn",
            name_ru: "Пряжа (клубок)",
            name_zh: "毛线"
          }
        }
      },
      things:{
        name_en:'Objects and things',
        name_ru:'Объекты и вещи',    
        values:{
          // 3. Одежда и аксессуары (№ 954–983...)
          glasses: {
            code: "&#128083;",
            name_en: "Glasses",
            name_ru: "Очки",
            name_zh: "眼镜"
          },
          sunglasses: {
            code: "&#128374;",
            name_en: "Sunglasses",
            name_ru: "Солнечные очки",
            name_zh: "墨镜"
          },
          goggles: {
            code: "&#129405;",
            name_en: "Goggles",
            name_ru: "Защитные очки",
            name_zh: "护目镜"
          },
          lab_coat: {
            code: "&#129404;",
            name_en: "Lab Coat",
            name_ru: "Лабораторный халат",
            name_zh: "白大褂"
          },
          necktie: {
            code: "&#128084;",
            name_en: "Necktie",
            name_ru: "Галстук",
            name_zh: "领带"
          },
          t_shirt: {
            code: "&#128085;",
            name_en: "T-Shirt",
            name_ru: "Футболка",
            name_zh: "T恤"
          },
          jeans: {
            code: "&#128086;",
            name_en: "Jeans",
            name_ru: "Джинсы",
            name_zh: "牛仔裤"
          },
          scarf: {
            code: "&#129507;",
            name_en: "Scarf",
            name_ru: "Шарф",
            name_zh: "围巾"
          },
          gloves: {
            code: "&#129508;",
            name_en: "Gloves",
            name_ru: "Перчатки",
            name_zh: "手套"
          },
          coat: {
            code: "&#129509;",
            name_en: "Coat",
            name_ru: "Пальто / куртка",
            name_zh: "外套"
          },
          socks: {
            code: "&#129510;",
            name_en: "Socks",
            name_ru: "Носки",
            name_zh: "袜子"
          },
          dress: {
            code: "&#128087;",
            name_en: "Dress",
            name_ru: "Платье",
            name_zh: "连衣裙"
          },
          kimono: {
            code: "&#128088;",
            name_en: "Kimono",
            name_ru: "Кимоно",
            name_zh: "和服"
          },
          bikini: {
            code: "&#128089;",
            name_en: "Bikini",
            name_ru: "Бикини",
            name_zh: "比基尼"
          },
          woman_clothes: {
            code: "&#128090;",
            name_en: "Woman’s Clothes",
            name_ru: "Женская одежда (блузка)",
            name_zh: "女装"
          },
          purse: {
            code: "&#128091;",
            name_en: "Purse",
            name_ru: "Дамская сумочка",
            name_zh: "钱包"
          },
          handbag: {
            code: "&#128092;",
            name_en: "Handbag",
            name_ru: "Сумочка",
            name_zh: "手提包"
          },
          clutch_bag: {
            code: "&#128093;",
            name_en: "Clutch Bag",
            name_ru: "Клатч",
            name_zh: "手袋"
          },
          shopping_bags: {
            code: "&#128717;",
            name_en: "Shopping Bags",
            name_ru: "Сумки для покупок",
            name_zh: "购物袋"
          },
          backpack: {
            code: "&#127890;",
            name_en: "Backpack",
            name_ru: "Рюкзак",
            name_zh: "书包"
          },
          man_shoe: {
            code: "&#128094;",
            name_en: "Man’s Shoe",
            name_ru: "Мужская обувь",
            name_zh: "男鞋"
          },
          running_shoe: {
            code: "&#128095;",
            name_en: "Running Shoe",
            name_ru: "Кроссовок",
            name_zh: "跑鞋"
          },
          hiking_boot: {
            code: "&#129406;",
            name_en: "Hiking Boot",
            name_ru: "Походный ботинок",
            name_zh: "登山鞋"
          },
          flat_shoe: {
            code: "&#129407;",
            name_en: "Flat Shoe",
            name_ru: "Балетка / обувь без каблука",
            name_zh: "平底鞋"
          },
          high_heeled_shoe: {
            code: "&#128096;",
            name_en: "High-Heeled Shoe",
            name_ru: "Туфля на каблуке",
            name_zh: "高跟鞋"
          },
          sandal: {
            code: "&#128097;",
            name_en: "Woman’s Sandal",
            name_ru: "Женская сандалия",
            name_zh: "女式凉鞋"
          },
          boot: {
            code: "&#128098;",
            name_en: "Woman’s Boot",
            name_ru: "Женский сапог",
            name_zh: "女靴"
          },
          crown: {
            code: "&#128081;",
            name_en: "Crown",
            name_ru: "Корона",
            name_zh: "皇冠"
          },
          womans_hat: {
            code: "&#128082;",
            name_en: "Woman’s Hat",
            name_ru: "Женская шляпа",
            name_zh: "女帽"
          },
          top_hat: {
            code: "&#127913;",
            name_en: "Top Hat",
            name_ru: "Цилиндр",
            name_zh: "礼帽"
          },
          mortar_board: {
            code: "&#127891;",
            name_en: "Graduation Cap",
            name_ru: "Выпускная шапка",
            name_zh: "毕业帽"
          },
          billed_cap: {
            code: "&#129506;",
            name_en: "Billed Cap",
            name_ru: "Кепка / бейсболка",
            name_zh: "鸭舌帽"
          },
          rescue_worker_helmet: {
            code: "&#9937;",
            name_en: "Rescue Worker Helmet",
            name_ru: "Защитная каска с крестом",
            name_zh: "白十字头盔"
          },
          prayer_beads: {
            code: "&#128255;",
            name_en: "Prayer Beads",
            name_ru: "Чётки",
            name_zh: "念珠"
          },
          lipstick: {
            code: "&#128132;",
            name_en: "Lipstick",
            name_ru: "Помада",
            name_zh: "唇膏"
          },
          ring: {
            code: "&#128141;",
            name_en: "Ring",
            name_ru: "Кольцо",
            name_zh: "戒指"
          },
          gem_stone: {
            code: "&#128142;",
            name_en: "Gem Stone",
            name_ru: "Драгоценный камень",
            name_zh: "宝石"
          },
          mute: {
            code: "&#128263;",
            name_en: "Muted Speaker",
            name_ru: "Звук выключен (динамик)",
            name_zh: "静音"
          },
          speaker: {
            code: "&#128264;",
            name_en: "Speaker Low Volume",
            name_ru: "Динамик (низкая громкость)",
            name_zh: "低音量的扬声器"
          },
          sound: {
            code: "&#128265;",
            name_en: "Speaker Medium Volume",
            name_ru: "Динамик (средняя громкость)",
            name_zh: "中音量的扬声器"
          },
          loud_sound: {
            code: "&#128266;",
            name_en: "Speaker High Volume",
            name_ru: "Динамик (высокая громкость)",
            name_zh: "高音量的扬声器"
          },
          loudspeaker: {
            code: "&#128226;",
            name_en: "Loudspeaker",
            name_ru: "Громкоговоритель",
            name_zh: "喇叭"
          },
          mega: {
            code: "&#128227;",
            name_en: "Megaphone",
            name_ru: "Мегафон",
            name_zh: "扩音器"
          },
          postal_horn: {
            code: "&#128239;",
            name_en: "Postal Horn",
            name_ru: "Почтовый рожок",
            name_zh: "邮号"
          },
          bell: {
            code: "&#128276;",
            name_en: "Bell",
            name_ru: "Колокол",
            name_zh: "铃铛"
          },
          no_bell: {
            code: "&#128277;",
            name_en: "Bell with Slash",
            name_ru: "Колокол (без звука)",
            name_zh: "禁止响铃"
          },
          musical_score: {
            code: "&#127932;",
            name_en: "Musical Score",
            name_ru: "Нотная партитура",
            name_zh: "乐谱"
          },
          musical_note: {
            code: "&#127925;",
            name_en: "Musical Note",
            name_ru: "Музыкальная нота",
            name_zh: "音符"
          },
          notes: {
            code: "&#127926;",
            name_en: "Musical Notes",
            name_ru: "Музыкальные ноты",
            name_zh: "多个音符"
          },
          studio_microphone: {
            code: "&#127897;",
            name_en: "Studio Microphone",
            name_ru: "Студийный микрофон",
            name_zh: "录音室麦克风"
          },
          level_slider: {
            code: "&#127898;",
            name_en: "Level Slider",
            name_ru: "Слайдер громкости",
            name_zh: "电平滑块"
          },
          control_knobs: {
            code: "&#127899;",
            name_en: "Control Knobs",
            name_ru: "Крутилки (регуляторы)",
            name_zh: "控制旋钮"
          },
          microphone: {
            code: "&#127908;",
            name_en: "Microphone",
            name_ru: "Микрофон",
            name_zh: "麦克风"
          },
          headphones: {
            code: "&#127911;",
            name_en: "Headphones",
            name_ru: "Наушники",
            name_zh: "耳机"
          },
          radio: {
            code: "&#128251;",
            name_en: "Radio",
            name_ru: "Радио",
            name_zh: "收音机"
          },
          saxophone: {
            code: "&#127927;",
            name_en: "Saxophone",
            name_ru: "Саксофон",
            name_zh: "萨克斯管"
          },
          guitar: {
            code: "&#127928;",
            name_en: "Guitar",
            name_ru: "Гитара",
            name_zh: "吉他"
          },
          musical_keyboard: {
            code: "&#127929;",
            name_en: "Musical Keyboard",
            name_ru: "Клавиши (синтезатор)",
            name_zh: "音乐键盘"
          },
          trumpet: {
            code: "&#127930;",
            name_en: "Trumpet",
            name_ru: "Труба",
            name_zh: "小号"
          },
          violin: {
            code: "&#127931;",
            name_en: "Violin",
            name_ru: "Скрипка",
            name_zh: "小提琴"
          },
          drum: {
            code: "&#129345;",
            name_en: "Drum",
            name_ru: "Барабан",
            name_zh: "鼓"
          },
          iphone: {
            code: "&#128241;",
            name_en: "Mobile Phone",
            name_ru: "Мобильный телефон",
            name_zh: "手机"
          },
          calling: {
            code: "&#128242;",
            name_en: "Mobile Phone with Arrow",
            name_ru: "Телефон (вызов)",
            name_zh: "带有箭头的手机"
          },
          phone: {
            code: "&#9742;",
            name_en: "Telephone",
            name_ru: "Телефонный аппарат",
            name_zh: "电话"
          },
          telephone_receiver: {
            code: "&#128222;",
            name_en: "Telephone Receiver",
            name_ru: "Телефонная трубка",
            name_zh: "电话听筒"
          },
          pager: {
            code: "&#128223;",
            name_en: "Pager",
            name_ru: "Пейджер",
            name_zh: "寻呼机"
          },
          fax: {
            code: "&#128224;",
            name_en: "Fax Machine",
            name_ru: "Факс",
            name_zh: "传真机"
          },
          battery: {
            code: "&#128267;",
            name_en: "Battery",
            name_ru: "Батарея",
            name_zh: "电池"
          },
          electric_plug: {
            code: "&#128268;",
            name_en: "Electric Plug",
            name_ru: "Электрическая вилка",
            name_zh: "电源插头"
          },
          computer: {
            code: "&#128187;",
            name_en: "Laptop Computer",
            name_ru: "Ноутбук",
            name_zh: "笔记本电脑"
          },
          desktop_computer: {
            code: "&#128421;",
            name_en: "Desktop Computer",
            name_ru: "Настольный компьютер",
            name_zh: "台式电脑"
          },
          printer: {
            code: "&#128424;",
            name_en: "Printer",
            name_ru: "Принтер",
            name_zh: "打印机"
          },
          keyboard: {
            code: "&#9000;",
            name_en: "Keyboard",
            name_ru: "Клавиатура",
            name_zh: "键盘"
          },
          mouse: {
            code: "&#128433;",
            name_en: "Computer Mouse",
            name_ru: "Компьютерная мышь",
            name_zh: "电脑鼠标"
          },
          trackball: {
            code: "&#128434;",
            name_en: "Trackball",
            name_ru: "Трекбол",
            name_zh: "轨迹球"
          },
          minidisc: {
            code: "&#128189;",
            name_en: "Computer Disk",
            name_ru: "Мини-диск",
            name_zh: "电脑光盘"
          },
          floppy_disk: {
            code: "&#128190;",
            name_en: "Floppy Disk",
            name_ru: "Флоппи-диск",
            name_zh: "软盘"
          },
          cd: {
            code: "&#128191;",
            name_en: "Optical Disc",
            name_ru: "Компакт-диск (CD)",
            name_zh: "光盘"
          },
          dvd: {
            code: "&#128192;",
            name_en: "DVD",
            name_ru: "DVD-диск",
            name_zh: "DVD"
          },
          abacus: {
            code: "&#129518;",
            name_en: "Abacus",
            name_ru: "Счёты",
            name_zh: "算盘"
          },
          movie_camera: {
            code: "&#127909;",
            name_en: "Movie Camera",
            name_ru: "Кинокамера",
            name_zh: "电影摄影机"
          },
          film_strip: {
            code: "&#127902;",
            name_en: "Film Frames",
            name_ru: "Киноплёнка (кадры)",
            name_zh: "影片帧"
          },
          film_projector: {
            code: "&#128253;",
            name_en: "Film Projector",
            name_ru: "Кинопроектор",
            name_zh: "电影放映机"
          },
          clapper: {
            code: "&#127916;",
            name_en: "Clapper Board",
            name_ru: "Хлопушка для съёмки",
            name_zh: "场记板"
          },
          tv: {
            code: "&#128250;",
            name_en: "Television",
            name_ru: "Телевизор",
            name_zh: "电视机"
          },
          camera: {
            code: "&#128247;",
            name_en: "Camera",
            name_ru: "Фотокамера",
            name_zh: "相机"
          },
          camera_flash: {
            code: "&#128248;",
            name_en: "Camera with Flash",
            name_ru: "Камера со вспышкой",
            name_zh: "开闪光灯的相机"
          },
          video_camera: {
            code: "&#128249;",
            name_en: "Video Camera",
            name_ru: "Видеокамера",
            name_zh: "摄像机"
          },
          vhs: {
            code: "&#128252;",
            name_en: "Videocassette",
            name_ru: "Видеокассета",
            name_zh: "录像带"
          },
          mag: {
            code: "&#128269;",
            name_en: "Magnifying Glass Tilted Left",
            name_ru: "Лупа (влево)",
            name_zh: "左斜的放大镜"
          },
          mag_right: {
            code: "&#128270;",
            name_en: "Magnifying Glass Tilted Right",
            name_ru: "Лупа (вправо)",
            name_zh: "右斜的放大镜"
          },
          candle: {
            code: "&#128367;",
            name_en: "Candle",
            name_ru: "Свеча",
            name_zh: "蜡烛"
          },
          bulb: {
            code: "&#128161;",
            name_en: "Light Bulb",
            name_ru: "Лампочка",
            name_zh: "灯泡"
          },
          flashlight: {
            code: "&#128294;",
            name_en: "Flashlight",
            name_ru: "Фонарик",
            name_zh: "手电筒"
          },
          izakaya_lantern: {
            code: "&#127982;",
            name_en: "Red Paper Lantern",
            name_ru: "Красный бумажный фонарь",
            name_zh: "红灯笼"
          },
          notebook_with_decorative_cover: {
            code: "&#128212;",
            name_en: "Notebook with Decorative Cover",
            name_ru: "Блокнот с узором",
            name_zh: "精装笔记本"
          },
          closed_book: {
            code: "&#128213;",
            name_en: "Closed Book",
            name_ru: "Закрытая книга",
            name_zh: "合上的书本"
          },
          book: {
            code: "&#128214;",
            name_en: "Open Book",
            name_ru: "Открытая книга",
            name_zh: "打开的书本"
          },
          green_book: {
            code: "&#128215;",
            name_en: "Green Book",
            name_ru: "Зелёная книга",
            name_zh: "绿色书本"
          },
          blue_book: {
            code: "&#128216;",
            name_en: "Blue Book",
            name_ru: "Синяя книга",
            name_zh: "蓝色书本"
          },
          orange_book: {
            code: "&#128217;",
            name_en: "Orange Book",
            name_ru: "Оранжевая книга",
            name_zh: "橙色书本"
          },
          books: {
            code: "&#128218;",
            name_en: "Books",
            name_ru: "Книги",
            name_zh: "书"
          },
          notebook: {
            code: "&#128211;",
            name_en: "Notebook",
            name_ru: "Блокнот",
            name_zh: "笔记本"
          },
          ledger: {
            code: "&#128210;",
            name_en: "Ledger",
            name_ru: "Учётная книга",
            name_zh: "账本"
          },
          page_with_curl: {
            code: "&#128195;",
            name_en: "Page with Curl",
            name_ru: "Лист с загнутым уголком",
            name_zh: "卷边的页面"
          },
          scroll: {
            code: "&#128220;",
            name_en: "Scroll",
            name_ru: "Свиток",
            name_zh: "卷轴"
          },
          page_facing_up: {
            code: "&#128196;",
            name_en: "Page Facing Up",
            name_ru: "Лист (текст)",
            name_zh: "文件"
          },
          newspaper: {
            code: "&#128240;",
            name_en: "Newspaper",
            name_ru: "Газета",
            name_zh: "报纸"
          },
          newspaper_roll: {
            code: "&#128478;",
            name_en: "Rolled-Up Newspaper",
            name_ru: "Скрученная газета",
            name_zh: "卷起来的报纸"
          },
          bookmark_tabs: {
            code: "&#128209;",
            name_en: "Bookmark Tabs",
            name_ru: "Закладки (несколько)",
            name_zh: "标签页"
          },
          bookmark: {
            code: "&#128278;",
            name_en: "Bookmark",
            name_ru: "Закладка",
            name_zh: "书签"
          },
          label: {
            code: "&#127991;",
            name_en: "Label",
            name_ru: "Ярлык/этикетка",
            name_zh: "标签"
          },
          moneybag: {
            code: "&#128176;",
            name_en: "Money Bag",
            name_ru: "Мешок денег",
            name_zh: "钱袋"
          },
          yen: {
            code: "&#128180;",
            name_en: "Yen Banknote",
            name_ru: "Банкнота йены",
            name_zh: "日元"
          },
          dollar: {
            code: "&#128181;",
            name_en: "Dollar Banknote",
            name_ru: "Банкнота доллара",
            name_zh: "美元"
          },
          euro: {
            code: "&#128182;",
            name_en: "Euro Banknote",
            name_ru: "Банкнота евро",
            name_zh: "欧元"
          },
          pound: {
            code: "&#128183;",
            name_en: "Pound Banknote",
            name_ru: "Банкнота фунта",
            name_zh: "英镑"
          },
          money_with_wings: {
            code: "&#128184;",
            name_en: "Money with Wings",
            name_ru: "Деньги с крыльями",
            name_zh: "长翅膀的钱"
          },
          credit_card: {
            code: "&#128179;",
            name_en: "Credit Card",
            name_ru: "Банковская карта",
            name_zh: "信用卡"
          },
          receipt: {
            code: "&#129534;",
            name_en: "Receipt",
            name_ru: "Чек/квитанция",
            name_zh: "收据"
          },
          chart: {
            code: "&#128185;",
            name_en: "Chart Increasing with Yen",
            name_ru: "График роста (йена)",
            name_zh: "趋势向上且带有日元符号的图表"
          },
          currency_exchange: {
            code: "&#128177;",
            name_en: "Currency Exchange",
            name_ru: "Обмен валюты",
            name_zh: "货币兑换"
          },
          heavy_dollar_sign: {
            code: "&#128178;",
            name_en: "Heavy Dollar Sign",
            name_ru: "Жирный знак доллара",
            name_zh: "美元符号"
          },
          email: {
            code: "&#9993;",
            name_en: "Envelope",
            name_ru: "Конверт",
            name_zh: "信封"
          },
          e_mail: {
            code: "&#128231;",
            name_en: "E-Mail Symbol",
            name_ru: "Электронная почта",
            name_zh: "电子邮件"
          },
          incoming_envelope: {
            code: "&#128232;",
            name_en: "Incoming Envelope",
            name_ru: "Входящий конверт",
            name_zh: "来信"
          },
          envelope_with_arrow: {
            code: "&#128233;",
            name_en: "Envelope with Arrow",
            name_ru: "Конверт со стрелкой",
            name_zh: "收邮件"
          },
          outbox_tray: {
            code: "&#128228;",
            name_en: "Outbox Tray",
            name_ru: "Исходящая корзина/ящик",
            name_zh: "发件箱"
          },
          inbox_tray: {
            code: "&#128229;",
            name_en: "Inbox Tray",
            name_ru: "Входящая корзина/ящик",
            name_zh: "收件箱"
          },
          package: {
            code: "&#128230;",
            name_en: "Package",
            name_ru: "Посылка",
            name_zh: "包裹"
          },
          mailbox: {
            code: "&#128235;",
            name_en: "Closed Mailbox with Raised Flag",
            name_ru: "Почтовый ящик (закрыт, флажок поднят)",
            name_zh: "有待发信件"
          },
          mailbox_closed: {
            code: "&#128234;",
            name_en: "Closed Mailbox with Lowered Flag",
            name_ru: "Почтовый ящик (закрыт, флажок опущен)",
            name_zh: "无待发信件"
          },
          mailbox_with_mail: {
            code: "&#128236;",
            name_en: "Open Mailbox with Raised Flag",
            name_ru: "Открытый ящик (флажок поднят)",
            name_zh: "有新信件"
          },
          mailbox_with_no_mail: {
            code: "&#128237;",
            name_en: "Open Mailbox with Lowered Flag",
            name_ru: "Открытый ящик (флажок опущен)",
            name_zh: "无新信件"
          },
          postbox: {
            code: "&#128238;",
            name_en: "Postbox",
            name_ru: "Почтовый ящик (старый)",
            name_zh: "邮筒"
          },
          ballot_box: {
            code: "&#128499;",
            name_en: "Ballot Box with Ballot",
            name_ru: "Урна для голосования",
            name_zh: "投票箱"
          },
          pencil2: {
            code: "&#9999;",
            name_en: "Pencil",
            name_ru: "Карандаш",
            name_zh: "铅笔"
          },
          black_nib: {
            code: "&#10002;",
            name_en: "Black Nib",
            name_ru: "Чёрное перо (ручка)",
            name_zh: "黑色笔尖"
          },
          fountain_pen: {
            code: "&#128395;",
            name_en: "Fountain Pen",
            name_ru: "Перьевая ручка",
            name_zh: "钢笔"
          },
          pen: {
            code: "&#128394;",
            name_en: "Pen",
            name_ru: "Ручка",
            name_zh: "笔"
          },
          paintbrush: {
            code: "&#128396;",
            name_en: "Paintbrush",
            name_ru: "Кисточка",
            name_zh: "画笔"
          },
          crayon: {
            code: "&#128397;",
            name_en: "Crayon",
            name_ru: "Мелок",
            name_zh: "蜡笔"
          },
          memo: {
            code: "&#128221;",
            name_en: "Memo",
            name_ru: "Заметка (блокнот)",
            name_zh: "备忘录"
          },
          briefcase: {
            code: "&#128188;",
            name_en: "Briefcase",
            name_ru: "Портфель",
            name_zh: "公文包"
          },
          file_folder: {
            code: "&#128193;",
            name_en: "File Folder",
            name_ru: "Папка",
            name_zh: "文件夹"
          },
          open_file_folder: {
            code: "&#128194;",
            name_en: "Open File Folder",
            name_ru: "Открытая папка",
            name_zh: "打开的文件夹"
          },
          card_index_dividers: {
            code: "&#128450;",
            name_en: "Card Index Dividers",
            name_ru: "Разделители картотеки",
            name_zh: "索引分隔文件夹"
          },
          date: {
            code: "&#128197;",
            name_en: "Calendar",
            name_ru: "Календарь (дата)",
            name_zh: "日历"
          },
          calendar: {
            code: "&#128198;",
            name_en: "Tear-Off Calendar",
            name_ru: "Отрывной календарь",
            name_zh: "手撕日历"
          },
          spiral_notepad: {
            code: "&#128466;",
            name_en: "Spiral Notepad",
            name_ru: "Спиральный блокнот",
            name_zh: "线圈本"
          },
          spiral_calendar: {
            code: "&#128467;",
            name_en: "Spiral Calendar",
            name_ru: "Спиральный календарь",
            name_zh: "线圈日历"
          },
          card_index: {
            code: "&#128199;",
            name_en: "Card Index",
            name_ru: "Картотека",
            name_zh: "卡片索引"
          },
          chart_with_upwards_trend: {
            code: "&#128200;",
            name_en: "Chart Increasing",
            name_ru: "График роста",
            name_zh: "趋势向上的图表"
          },
          chart_with_downwards_trend: {
            code: "&#128201;",
            name_en: "Chart Decreasing",
            name_ru: "График падения",
            name_zh: "趋势向下的图表"
          },
          bar_chart: {
            code: "&#128202;",
            name_en: "Bar Chart",
            name_ru: "Столбчатая диаграмма",
            name_zh: "条形图"
          },
          clipboard: {
            code: "&#128203;",
            name_en: "Clipboard",
            name_ru: "Буфер / планшет",
            name_zh: "剪贴板"
          },
          pushpin: {
            code: "&#128204;",
            name_en: "Pushpin",
            name_ru: "Канцелярская кнопка",
            name_zh: "图钉"
          },
          round_pushpin: {
            code: "&#128205;",
            name_en: "Round Pushpin",
            name_ru: "Кнопка с круглой головкой",
            name_zh: "圆图钉"
          },
          paperclip: {
            code: "&#128206;",
            name_en: "Paperclip",
            name_ru: "Скрепка",
            name_zh: "回形针"
          },
          linked_paperclips: {
            code: "&#128391;",
            name_en: "Linked Paperclips",
            name_ru: "Соединённые скрепки",
            name_zh: "连起来的两个回形针"
          },
          straight_ruler: {
            code: "&#128207;",
            name_en: "Straight Edge Ruler",
            name_ru: "Прямая линейка",
            name_zh: "直尺"
          },
          triangular_ruler: {
            code: "&#128208;",
            name_en: "Triangular Ruler",
            name_ru: "Треугольная линейка",
            name_zh: "三角尺"
          },
          scissors: {
            code: "&#9986;",
            name_en: "Scissors",
            name_ru: "Ножницы",
            name_zh: "剪刀"
          },
          card_box: {
            code: "&#128451;",
            name_en: "Card File Box",
            name_ru: "Коробка для карточек",
            name_zh: "卡片盒"
          },
          file_cabinet: {
            code: "&#128452;",
            name_en: "File Cabinet",
            name_ru: "Шкаф для документов",
            name_zh: "文件柜"
          },
          wastebasket: {
            code: "&#128465;",
            name_en: "Wastebasket",
            name_ru: "Мусорная корзина",
            name_zh: "垃圾桶"
          },
          lock: {
            code: "&#128274;",
            name_en: "Locked",
            name_ru: "Замок (закрыт)",
            name_zh: "合上的锁"
          },
          unlock: {
            code: "&#128275;",
            name_en: "Unlocked",
            name_ru: "Замок (открыт)",
            name_zh: "打开的锁"
          },
          lock_with_ink_pen: {
            code: "&#128271;",
            name_en: "Locked with Pen",
            name_ru: "Замок с пером (электронная подпись)",
            name_zh: "墨水笔和锁"
          },
          closed_lock_with_key: {
            code: "&#128272;",
            name_en: "Locked with Key",
            name_ru: "Замок с ключом",
            name_zh: "钥匙和锁"
          },
          key: {
            code: "&#128273;",
            name_en: "Key",
            name_ru: "Ключ",
            name_zh: "钥匙"
          },
          old_key: {
            code: "&#128477;",
            name_en: "Old Key",
            name_ru: "Старый ключ",
            name_zh: "老式钥匙"
          },
          hammer: {
            code: "&#128296;",
            name_en: "Hammer",
            name_ru: "Молоток",
            name_zh: "锤子"
          },
          pick: {
            code: "&#9935;",
            name_en: "Pick",
            name_ru: "Кирка",
            name_zh: "镐"
          },
          hammer_and_pick: {
            code: "&#9874;",
            name_en: "Hammer and Pick",
            name_ru: "Молот и кирка",
            name_zh: "锤子与镐"
          },
          hammer_and_wrench: {
            code: "&#128736;",
            name_en: "Hammer and Wrench",
            name_ru: "Молоток и гаечный ключ",
            name_zh: "锤子与扳手"
          },
          dagger: {
            code: "&#128481;",
            name_en: "Dagger",
            name_ru: "Кинжал",
            name_zh: "匕首"
          },
          crossed_swords: {
            code: "&#9876;",
            name_en: "Crossed Swords",
            name_ru: "Скрещённые мечи",
            name_zh: "交叉放置的剑"
          },
          gun: {
            code: "&#128299;",
            name_en: "Water Pistol",
            name_ru: "Пистолет (водный)",
            name_zh: "水枪"
          },
          bow_and_arrow: {
            code: "&#127993;",
            name_en: "Bow and Arrow",
            name_ru: "Лук со стрелой",
            name_zh: "弓和箭"
          },
          shield: {
            code: "&#128737;",
            name_en: "Shield",
            name_ru: "Щит",
            name_zh: "盾牌"
          },
          wrench: {
            code: "&#128295;",
            name_en: "Wrench",
            name_ru: "Гаечный ключ",
            name_zh: "扳手"
          },
          nut_and_bolt: {
            code: "&#128297;",
            name_en: "Nut and Bolt",
            name_ru: "Гайка и болт",
            name_zh: "螺母与螺栓"
          },
          gear: {
            code: "&#9881;",
            name_en: "Gear",
            name_ru: "Шестерёнка",
            name_zh: "齿轮"
          },
          clamp: {
            code: "&#128476;",
            name_en: "Clamp",
            name_ru: "Тиски / зажим",
            name_zh: "夹钳"
          },
          balance_scale: {
            code: "&#9878;",
            name_en: "Balance Scale",
            name_ru: "Весы",
            name_zh: "天平"
          },
          link: {
            code: "&#128279;",
            name_en: "Link",
            name_ru: "Звено цепи / ссылка",
            name_zh: "链接"
          },
          chains: {
            code: "&#9939;",
            name_en: "Chains",
            name_ru: "Цепи",
            name_zh: "链条"
          },
          toolbox: {
            code: "&#129520;",
            name_en: "Toolbox",
            name_ru: "Ящик с инструментами",
            name_zh: "工具箱"
          },
          magnet: {
            code: "&#129522;",
            name_en: "Magnet",
            name_ru: "Магнит",
            name_zh: "磁铁"
          },
          alembic: {
            code: "&#9879;",
            name_en: "Alembic",
            name_ru: "Алембик (химический реторт)",
            name_zh: "蒸馏器"
          },
          test_tube: {
            code: "&#129514;",
            name_en: "Test Tube",
            name_ru: "Пробирка",
            name_zh: "试管"
          },
          petri_dish: {
            code: "&#129515;",
            name_en: "Petri Dish",
            name_ru: "Чаша Петри",
            name_zh: "培养皿"
          },
          dna: {
            code: "&#129516;",
            name_en: "DNA Double Helix",
            name_ru: "Спираль ДНК",
            name_zh: "DNA"
          },
          microscope: {
            code: "&#128300;",
            name_en: "Microscope",
            name_ru: "Микроскоп",
            name_zh: "显微镜"
          },
          telescope: {
            code: "&#128301;",
            name_en: "Telescope",
            name_ru: "Телескоп",
            name_zh: "望远镜"
          },
          satellite: {
            code: "&#128225;",
            name_en: "Satellite Antenna",
            name_ru: "Спутниковая антенна",
            name_zh: "卫星天线"
          },
          syringe: {
            code: "&#128137;",
            name_en: "Syringe",
            name_ru: "Шприц",
            name_zh: "注射器"
          },
          pill: {
            code: "&#128138;",
            name_en: "Pill",
            name_ru: "Таблетка",
            name_zh: "药丸"
          },
          door: {
            code: "&#128682;",
            name_en: "Door",
            name_ru: "Дверь",
            name_zh: "门"
          },
          bed: {
            code: "&#128719;",
            name_en: "Bed",
            name_ru: "Кровать",
            name_zh: "床"
          },
          couch_and_lamp: {
            code: "&#128715;",
            name_en: "Couch and Lamp",
            name_ru: "Диван и лампа",
            name_zh: "沙发和灯"
          },
          toilet: {
            code: "&#128701;",
            name_en: "Toilet",
            name_ru: "Туалет",
            name_zh: "马桶"
          },
          shower: {
            code: "&#128703;",
            name_en: "Shower",
            name_ru: "Душ",
            name_zh: "淋浴"
          },
          bathtub: {
            code: "&#128705;",
            name_en: "Bathtub",
            name_ru: "Ванна",
            name_zh: "浴缸"
          },
          lotion_bottle: {
            code: "&#129524;",
            name_en: "Lotion Bottle",
            name_ru: "Бутылочка с лосьоном",
            name_zh: "乳液瓶"
          },
          safety_pin: {
            code: "&#129527;",
            name_en: "Safety Pin",
            name_ru: "Предохранительная булавка",
            name_zh: "安全别针"
          },
          broom: {
            code: "&#129529;",
            name_en: "Broom",
            name_ru: "Метла",
            name_zh: "扫帚"
          },
          basket: {
            code: "&#129530;",
            name_en: "Basket",
            name_ru: "Корзина",
            name_zh: "筐"
          },
          roll_of_paper: {
            code: "&#129531;",
            name_en: "Roll of Paper",
            name_ru: "Рулон бумаги",
            name_zh: "卷纸"
          },
          soap: {
            code: "&#129532;",
            name_en: "Soap",
            name_ru: "Мыло",
            name_zh: "皂"
          },
          sponge: {
            code: "&#129533;",
            name_en: "Sponge",
            name_ru: "Губка",
            name_zh: "海绵"
          },
          fire_extinguisher: {
            code: "&#129519;",
            name_en: "Fire Extinguisher",
            name_ru: "Огнетушитель",
            name_zh: "灭火器"
          },
          shopping_cart: {
            code: "&#128722;",
            name_en: "Shopping Cart",
            name_ru: "Тележка для покупок",
            name_zh: "购物车"
          },
          smoking: {
            code: "&#128684;",
            name_en: "Cigarette",
            name_ru: "Сигарета",
            name_zh: "香烟"
          },
          coffin: {
            code: "&#9904;",
            name_en: "Coffin",
            name_ru: "Гроб",
            name_zh: "棺材"
          },
          funeral_urn: {
            code: "&#9905;",
            name_en: "Funeral Urn",
            name_ru: "Погребальная урна",
            name_zh: "骨灰缸"
          },
          moyai: {
            code: "&#128511;",
            name_en: "Moai",
            name_ru: "Моаи (статуя)",
            name_zh: "摩埃"
          }
        }
      },
      symbols:{
        name_en:'Symbols',
        name_ru:'Символы',
        values:{
          atm_sign: {
            code: "&#127975;",
            name_en: "ATM Sign",
            name_ru: "Знак банкомата",
            name_zh: "取款机"
          },
          // 1173: 🚮 (#128686)
          litter_in_bin_sign: {
            code: "&#128686;",
            name_en: "Litter in Bin Sign",
            name_ru: "Знак выбрасывания мусора",
            name_zh: "弃置垃圾"
          },
          // 1174: 🚰 (#128688)
          potable_water: {
            code: "&#128688;",
            name_en: "Potable Water Symbol",
            name_ru: "Символ питьевой воды",
            name_zh: "饮用水"
          },
          // 1175: ♿ (#9855)
          wheelchair_symbol: {
            code: "&#9855;",
            name_en: "Wheelchair Symbol",
            name_ru: "Знак инвалидной коляски",
            name_zh: "轮椅标识"
          },
          // 1176: 🚹 (#128697)
          mens_room: {
            code: "&#128697;",
            name_en: "Men’s Room",
            name_ru: "Мужской туалет",
            name_zh: "男厕"
          },
          // 1177: 🚺 (#128698)
          womens_room: {
            code: "&#128698;",
            name_en: "Women’s Room",
            name_ru: "Женский туалет",
            name_zh: "女厕"
          },
          // 1178: 🚻 (#128699)
          restroom: {
            code: "&#128699;",
            name_en: "Restroom",
            name_ru: "Туалет (общий)",
            name_zh: "卫生间"
          },
          // 1179: 🚼 (#128700)
          baby_symbol: {
            code: "&#128700;",
            name_en: "Baby Symbol",
            name_ru: "Знак младенца",
            name_zh: "宝宝"
          },
          // 1180: 🚾 (#128702)
          wc: {
            code: "&#128702;",
            name_en: "Water Closet",
            name_ru: "Туалет (WC)",
            name_zh: "厕所"
          },
          // 1181: 🛂 (#128706)
          passport_control: {
            code: "&#128706;",
            name_en: "Passport Control",
            name_ru: "Паспортный контроль",
            name_zh: "护照检查"
          },
          // 1182: 🛃 (#128707)
          customs: {
            code: "&#128707;",
            name_en: "Customs",
            name_ru: "Таможня",
            name_zh: "海关"
          },
          // 1183: 🛄 (#128708)
          baggage_claim: {
            code: "&#128708;",
            name_en: "Baggage Claim",
            name_ru: "Выдача багажа",
            name_zh: "提取行李"
          },
          // 1184: 🛅 (#128709)
          left_luggage: {
            code: "&#128709;",
            name_en: "Left Luggage",
            name_ru: "Камера хранения",
            name_zh: "寄存行李"
          },
          // 1185: ⚠ (#9888)
          warning: {
            code: "&#9888;",
            name_en: "Warning",
            name_ru: "Предупреждение",
            name_zh: "警告"
          },
          // 1186: 🚸 (#128696)
          children_crossing: {
            code: "&#128696;",
            name_en: "Children Crossing",
            name_ru: "Переход детей",
            name_zh: "儿童过街"
          },
          // 1187: ⛔ (#9940)
          no_entry: {
            code: "&#9940;",
            name_en: "No Entry",
            name_ru: "Въезд запрещён",
            name_zh: "禁止通行"
          },
          // 1188: 🚫 (#128683)
          prohibited: {
            code: "&#128683;",
            name_en: "Prohibited",
            name_ru: "Запрещено",
            name_zh: "禁止"
          },
          // 1189: 🚳 (#128691)
          no_bicycles: {
            code: "&#128691;",
            name_en: "No Bicycles",
            name_ru: "Движение на велосипедах запрещено",
            name_zh: "禁止自行车"
          },
          // 1190: 🚭 (#128685)
          no_smoking: {
            code: "&#128685;",
            name_en: "No Smoking",
            name_ru: "Курение запрещено",
            name_zh: "禁止吸烟"
          },
          // 1191: 🚯 (#128687)
          do_not_litter: {
            code: "&#128687;",
            name_en: "No Littering",
            name_ru: "Не мусорить",
            name_zh: "禁止乱扔垃圾"
          },
          // 1192: 🚱 (#128689)
          non_potable_water: {
            code: "&#128689;",
            name_en: "Non-Potable Water",
            name_ru: "Непитьевая вода",
            name_zh: "非饮用水"
          },
          // 1193: 🚷 (#128695)
          no_pedestrians: {
            code: "&#128695;",
            name_en: "No Pedestrians",
            name_ru: "Пешеходам вход запрещён",
            name_zh: "禁止行人通行"
          },
          // 1194: 📵 (#128245)
          no_mobile_phones: {
            code: "&#128245;",
            name_en: "No Mobile Phones",
            name_ru: "Запрещено использование мобильных",
            name_zh: "禁止使用手机"
          },
          // 1195: 🔞 (#128286)
          underage: {
            code: "&#128286;",
            name_en: "No One Under Eighteen",
            name_ru: "До 18 запрещено",
            name_zh: "18禁"
          },
          // 1196: ☢ (#9762)
          radioactive: {
            code: "&#9762;",
            name_en: "Radioactive",
            name_ru: "Радиоактивно",
            name_zh: "辐射"
          },
          // 1197: ☣ (#9763)
          biohazard: {
            code: "&#9763;",
            name_en: "Biohazard",
            name_ru: "Биологическая опасность",
            name_zh: "生物危害"
          },
          // 1198: ⬆ (#11014)
          up_arrow: {
            code: "&#11014;",
            name_en: "Up Arrow",
            name_ru: "Стрелка вверх",
            name_zh: "向上箭头"
          },
          // 1199: ↗ (#8599)
          arrow_upper_right: {
            code: "&#8599;",
            name_en: "Up-Right Arrow",
            name_ru: "Стрелка вверх-вправо",
            name_zh: "右上箭头"
          },
          // 1200: ➡ (#10145)
          arrow_right: {
            code: "&#10145;",
            name_en: "Right Arrow",
            name_ru: "Стрелка вправо",
            name_zh: "向右箭头"
          },
          // 1201: ↘ (#8600)
          arrow_lower_right: {
            code: "&#8600;",
            name_en: "Down-Right Arrow",
            name_ru: "Стрелка вниз-вправо",
            name_zh: "右下箭头"
          },
          // 1202: ⬇ (#11015)
          down_arrow: {
            code: "&#11015;",
            name_en: "Down Arrow",
            name_ru: "Стрелка вниз",
            name_zh: "向下箭头"
          },
          // 1203: ↙ (#8601)
          arrow_lower_left: {
            code: "&#8601;",
            name_en: "Down-Left Arrow",
            name_ru: "Стрелка вниз-влево",
            name_zh: "左下箭头"
          },
          // 1204: ⬅ (#11013)
          arrow_left: {
            code: "&#11013;",
            name_en: "Left Arrow",
            name_ru: "Стрелка влево",
            name_zh: "向左箭头"
          },
          // 1205: ↖ (#8598)
          arrow_upper_left: {
            code: "&#8598;",
            name_en: "Up-Left Arrow",
            name_ru: "Стрелка вверх-влево",
            name_zh: "左上箭头"
          },
          // 1206: ↕ (#8597)
          arrow_up_down: {
            code: "&#8597;",
            name_en: "Up-Down Arrow",
            name_ru: "Стрелка вверх-вниз",
            name_zh: "上下箭头"
          },
          // 1207: ↔ (#8596)
          arrow_left_right: {
            code: "&#8596;",
            name_en: "Left-Right Arrow",
            name_ru: "Стрелка влево-вправо",
            name_zh: "左右箭头"
          },
          // 1208: ↩ (#8617)
          right_hook: {
            code: "&#8617;",
            name_en: "Right Arrow Curving Left",
            name_ru: "Стрелка вправо с загибом налево",
            name_zh: "右转弯箭头"
          },
          // 1209: ↪ (#8618)
          leftwards_arrow_with_hook: {
            code: "&#8618;",
            name_en: "Left Arrow Curving Right",
            name_ru: "Стрелка влево с загибом направо",
            name_zh: "左转弯箭头"
          },
          // 1210: ⤴ (#10548)
          arrow_heading_up: {
            code: "&#10548;",
            name_en: "Arrow Pointing Right Then Curving Up",
            name_ru: "Стрелка вправо, поворот вверх",
            name_zh: "右上弯箭头"
          },
          // 1211: ⤵ (#10549)
          arrow_heading_down: {
            code: "&#10549;",
            name_en: "Arrow Pointing Right Then Curving Down",
            name_ru: "Стрелка вправо, поворот вниз",
            name_zh: "右下弯箭头"
          },
          // 1212: 🔃 (#128259)
          arrows_clockwise: {
            code: "&#128259;",
            name_en: "Clockwise Arrows Button",
            name_ru: "Стрелки по часовой стрелке (цикличный)",
            name_zh: "顺时针垂直箭头"
          },
          // 1213: 🔄 (#128260)
          arrows_counterclockwise: {
            code: "&#128260;",
            name_en: "Counterclockwise Arrows Button",
            name_ru: "Стрелки против часовой стрелки",
            name_zh: "逆时针箭头按钮"
          },
          // 1214: 🔙 (#128281)
          back: {
            code: "&#128281;",
            name_en: "Back Arrow",
            name_ru: "Кнопка «Назад»",
            name_zh: "返回箭头"
          },
          // 1215: 🔚 (#128282)
          end: {
            code: "&#128282;",
            name_en: "End Arrow",
            name_ru: "Кнопка «Конец»",
            name_zh: "结束箭头"
          },
          // 1216: 🔛 (#128283)
          on: {
            code: "&#128283;",
            name_en: "On! Arrow",
            name_ru: "Кнопка «ON!»",
            name_zh: "ON 箭头"
          },
          // 1217: 🔜 (#128284)
          soon: {
            code: "&#128284;",
            name_en: "Soon Arrow",
            name_ru: "Кнопка «Скоро»",
            name_zh: "SOON 箭头"
          },
          // 1218: 🔝 (#128285)
          top: {
            code: "&#128285;",
            name_en: "Top Arrow",
            name_ru: "Кнопка «Наверх»",
            name_zh: "置顶"
          },
          // 1219: 🛐 (#128720)
          place_of_worship: {
            code: "&#128720;",
            name_en: "Place of Worship",
            name_ru: "Место поклонения",
            name_zh: "宗教场所"
          },
          // 1220: ⚛ (#9883)
          atom_symbol: {
            code: "&#9883;",
            name_en: "Atom Symbol",
            name_ru: "Символ атома",
            name_zh: "原子符号"
          },
          // 1221: 🕉 (#128329)
          om: {
            code: "&#128329;",
            name_en: "Om Symbol",
            name_ru: "Символ Ом",
            name_zh: "奥姆"
          },
          // 1222: ✡ (#10017)
          star_of_david: {
            code: "&#10017;",
            name_en: "Star of David",
            name_ru: "Звезда Давида",
            name_zh: "大卫之星"
          },
          // 1223: ☸ (#9784)
          wheel_of_dharma: {
            code: "&#9784;",
            name_en: "Wheel of Dharma",
            name_ru: "Колесо Дхармы",
            name_zh: "法轮"
          },
          // 1224: ☯ (#9775)
          yin_yang: {
            code: "&#9775;",
            name_en: "Yin Yang",
            name_ru: "Инь-Ян",
            name_zh: "阴阳"
          },
          // 1225: ✝ (#10013)
          latin_cross: {
            code: "&#10013;",
            name_en: "Latin Cross",
            name_ru: "Латинский крест",
            name_zh: "十字架"
          },
          // 1226: ☦ (#9766)
          orthodox_cross: {
            code: "&#9766;",
            name_en: "Orthodox Cross",
            name_ru: "Православный крест",
            name_zh: "东正教十字架"
          },
          // 1227: ☪ (#9770)
          star_and_crescent: {
            code: "&#9770;",
            name_en: "Star and Crescent",
            name_ru: "Полумесяц и звезда",
            name_zh: "星月"
          },
          // 1228: ☮ (#9774)
          peace_symbol: {
            code: "&#9774;",
            name_en: "Peace Symbol",
            name_ru: "Символ мира",
            name_zh: "和平符号"
          },
          // 1229: 🕎 (#128334)
          menorah: {
            code: "&#128334;",
            name_en: "Menorah",
            name_ru: "Менора",
            name_zh: "烛台"
          },
          // 1230: 🔯 (#128303)
          six_pointed_star: {
            code: "&#128303;",
            name_en: "Dotted Six-Pointed Star",
            name_ru: "Шестиконечная звезда (с точками)",
            name_zh: "带中间点的六芒星"
          },
          // 1231: ♈ (#9800)
          aries: {
            code: "&#9800;",
            name_en: "Aries",
            name_ru: "Овен",
            name_zh: "白羊座"
          },
          // 1232: ♉ (#9801)
          taurus: {
            code: "&#9801;",
            name_en: "Taurus",
            name_ru: "Телец",
            name_zh: "金牛座"
          },
          // 1233: ♊ (#9802)
          gemini: {
            code: "&#9802;",
            name_en: "Gemini",
            name_ru: "Близнецы",
            name_zh: "双子座"
          },
          // 1234: ♋ (#9803)
          cancer: {
            code: "&#9803;",
            name_en: "Cancer",
            name_ru: "Рак",
            name_zh: "巨蟹座"
          },
          // 1235: ♌ (#9804)
          leo: {
            code: "&#9804;",
            name_en: "Leo",
            name_ru: "Лев",
            name_zh: "狮子座"
          },
          // 1236: ♍ (#9805)
          virgo: {
            code: "&#9805;",
            name_en: "Virgo",
            name_ru: "Дева",
            name_zh: "处女座"
          },
          // 1237: ♎ (#9806)
          libra: {
            code: "&#9806;",
            name_en: "Libra",
            name_ru: "Весы",
            name_zh: "天秤座"
          },
          // 1238: ♏ (#9807)
          scorpius: {
            code: "&#9807;",
            name_en: "Scorpio",
            name_ru: "Скорпион",
            name_zh: "天蝎座"
          },
          // 1239: ♐ (#9808)
          sagittarius: {
            code: "&#9808;",
            name_en: "Sagittarius",
            name_ru: "Стрелец",
            name_zh: "射手座"
          },
          // 1240: ♑ (#9809)
          capricorn: {
            code: "&#9809;",
            name_en: "Capricorn",
            name_ru: "Козерог",
            name_zh: "摩羯座"
          },
          // 1241: ♒ (#9810)
          aquarius: {
            code: "&#9810;",
            name_en: "Aquarius",
            name_ru: "Водолей",
            name_zh: "水瓶座"
          },
          // 1242: ♓ (#9811)
          pisces: {
            code: "&#9811;",
            name_en: "Pisces",
            name_ru: "Рыбы",
            name_zh: "双鱼座"
          },
          // 1243: ⛎ (#9934)
          ophiuchus: {
            code: "&#9934;",
            name_en: "Ophiuchus",
            name_ru: "Змееносец",
            name_zh: "蛇夫座"
          },
          // 1244: 🔀 (#128256)
          shuffle_tracks_button: {
            code: "&#128256;",
            name_en: "Shuffle Tracks Button",
            name_ru: "Перемешивание треков",
            name_zh: "随机播放"
          },
          // 1245: 🔁 (#128257)
          repeat_button: {
            code: "&#128257;",
            name_en: "Repeat Button",
            name_ru: "Кнопка повтора",
            name_zh: "重复"
          },
          // 1246: 🔂 (#128258)
          repeat_single_button: {
            code: "&#128258;",
            name_en: "Repeat Single Button",
            name_ru: "Кнопка повтора одного",
            name_zh: "单曲循环"
          },
          // 1247: ▶ (#9654)
          play_button: {
            code: "&#9654;",
            name_en: "Play Button",
            name_ru: "Кнопка «Играть»",
            name_zh: "播放"
          },
          // 1248: ⏩ (#9193)
          fast_forward_button: {
            code: "&#9193;",
            name_en: "Fast-Forward Button",
            name_ru: "Быстрая перемотка вперёд",
            name_zh: "快进"
          },
          // 1249: ⏭ (#9197)
          next_track_button: {
            code: "&#9197;",
            name_en: "Next Track Button",
            name_ru: "Следующий трек",
            name_zh: "下一曲"
          },
          // 1250: ⏯ (#9199)
          play_or_pause_button: {
            code: "&#9199;",
            name_en: "Play or Pause Button",
            name_ru: "Играть / Пауза",
            name_zh: "播放或暂停"
          },
          // 1251: ◀ (#9664)
          reverse_button: {
            code: "&#9664;",
            name_en: "Reverse Button",
            name_ru: "Кнопка назад (Reverse)",
            name_zh: "向左三角"
          },
          // 1252: ⏪ (#9194)
          fast_reverse_button: {
            code: "&#9194;",
            name_en: "Fast Reverse Button",
            name_ru: "Быстрая перемотка назад",
            name_zh: "快退"
          },
          // 1253: ⏮ (#9198)
          previous_track_button: {
            code: "&#9198;",
            name_en: "Previous Track Button",
            name_ru: "Предыдущий трек",
            name_zh: "上一曲"
          },
          // 1254: 🔼 (#128316)
          upwards_button: {
            code: "&#128316;",
            name_en: "Upwards Button",
            name_ru: "Кнопка вверх",
            name_zh: "向上三角"
          },
          // 1255: ⏫ (#9195)
          fast_up_button: {
            code: "&#9195;",
            name_en: "Fast Up Button",
            name_ru: "Быстрая перемотка вверх",
            name_zh: "向上双箭头"
          },
          // 1256: 🔽 (#128317)
          downwards_button: {
            code: "&#128317;",
            name_en: "Downwards Button",
            name_ru: "Кнопка вниз",
            name_zh: "向下三角"
          },
          // 1257: ⏬ (#9196)
          fast_down_button: {
            code: "&#9196;",
            name_en: "Fast Down Button",
            name_ru: "Быстрая перемотка вниз",
            name_zh: "向下双箭头"
          },
          // 1258: ⏸ (#9208)
          pause_button: {
            code: "&#9208;",
            name_en: "Pause Button",
            name_ru: "Пауза",
            name_zh: "暂停"
          },
          // 1259: ⏹ (#9209)
          stop_button: {
            code: "&#9209;",
            name_en: "Stop Button",
            name_ru: "Стоп",
            name_zh: "停止"
          },
          // 1260: ⏺ (#9210)
          record_button: {
            code: "&#9210;",
            name_en: "Record Button",
            name_ru: "Запись",
            name_zh: "录制"
          },
          // 1261: ⏏ (#9167)
          eject_button: {
            code: "&#9167;",
            name_en: "Eject Button",
            name_ru: "Извлечение",
            name_zh: "推出"
          },
          // 1262: 🎦 (#127910)
          cinema: {
            code: "&#127910;",
            name_en: "Cinema",
            name_ru: "Кинотеатр",
            name_zh: "电影院"
          },
          // 1263: 🔅 (#128261)
          dim_button: {
            code: "&#128261;",
            name_en: "Dim Button",
            name_ru: "Понижение яркости",
            name_zh: "低亮度"
          },
          // 1264: 🔆 (#128262)
          bright_button: {
            code: "&#128262;",
            name_en: "Bright Button",
            name_ru: "Повышение яркости",
            name_zh: "高亮度"
          },
          // 1265: 📶 (#128246)
          antenna_bars: {
            code: "&#128246;",
            name_en: "Antenna Bars",
            name_ru: "Уровень сигнала (сети)",
            name_zh: "信号强度条"
          },
          // 1266: 📳 (#128243)
          vibration_mode: {
            code: "&#128243;",
            name_en: "Vibration Mode",
            name_ru: "Режим вибрации",
            name_zh: "振动模式"
          },
          // 1267: 📴 (#128244)
          mobile_phone_off: {
            code: "&#128244;",
            name_en: "Mobile Phone Off",
            name_ru: "Телефон выключен",
            name_zh: "手机关机"
          },
          // 1268: ♀ (#9792)
          female_sign: {
            code: "&#9792;",
            name_en: "Female Sign",
            name_ru: "Женский символ",
            name_zh: "女性符号"
          },
          // 1269: ♂ (#9794)
          male_sign: {
            code: "&#9794;",
            name_en: "Male Sign",
            name_ru: "Мужской символ",
            name_zh: "男性符号"
          },
          // 1270: ⚕ (#9877)
          medical_symbol: {
            code: "&#9877;",
            name_en: "Medical Symbol",
            name_ru: "Медицинский символ",
            name_zh: "医疗标志"
          },
          // 1271: ♾ (#9854)
          infinity: {
            code: "&#9854;",
            name_en: "Infinity",
            name_ru: "Знак бесконечности",
            name_zh: "无穷大"
          },
          // 1272: ♻ (#9851)
          recycle: {
            code: "&#9851;",
            name_en: "Recycle Symbol",
            name_ru: "Символ переработки",
            name_zh: "回收标志"
          },
          // 1273: ⚜ (#9884)
          fleur_de_lis: {
            code: "&#9884;",
            name_en: "Fleur-de-lis",
            name_ru: "Флёр-де-лис",
            name_zh: "百合花饰"
          },
          // 1274: 🔱 (#128305)
          trident_emblem: {
            code: "&#128305;",
            name_en: "Trident Emblem",
            name_ru: "Эмблема трезубца",
            name_zh: "三叉戟徽章"
          },
          // 1275: 📛 (#128219)
          name_badge: {
            code: "&#128219;",
            name_en: "Name Badge",
            name_ru: "Бейдж с именем",
            name_zh: "姓名牌"
          },
          // 1276: 🔰 (#128304)
          japanese_symbol_for_beginner: {
            code: "&#128304;",
            name_en: "Japanese Symbol for Beginner",
            name_ru: "Японский символ новичка",
            name_zh: "日本新手驾驶标志"
          },
          // 1277: ⭕ (#11093)
          hollow_red_circle: {
            code: "&#11093;",
            name_en: "Hollow Red Circle",
            name_ru: "Пустой красный круг",
            name_zh: "红色空心圆圈"
          },
          // 1278: ✅ (#9989)
          white_check_mark: {
            code: "&#9989;",
            name_en: "White Heavy Check Mark",
            name_ru: "Белая галочка",
            name_zh: "勾号按钮"
          },
          // 1279: ☑ (#9745)
          ballot_box_with_check: {
            code: "&#9745;",
            name_en: "Ballot Box with Check",
            name_ru: "Флажок (галочка в квадратике)",
            name_zh: "勾选框"
          },
          // 1280: ✔ (#10004)
          heavy_check_mark: {
            code: "&#10004;",
            name_en: "Heavy Check Mark",
            name_ru: "Галочка",
            name_zh: "勾号"
          },
          // 1281: ✖ (#10006)
          heavy_multiplication_x: {
            code: "&#10006;",
            name_en: "Heavy Multiplication X",
            name_ru: "Тяжёлый крест (крестик)",
            name_zh: "乘号"
          },
          // 1282: ❌ (#10060)
          cross_mark: {
            code: "&#10060;",
            name_en: "Cross Mark",
            name_ru: "Красный крест (запрещение)",
            name_zh: "叉号"
          },
          // 1283: ❎ (#10062)
          negative_squared_cross_mark: {
            code: "&#10062;",
            name_en: "Negative Squared Cross Mark",
            name_ru: "Квадратный крестик",
            name_zh: "叉号按钮"
          },
          // 1284: ➕ (#10133)
          heavy_plus_sign: {
            code: "&#10133;",
            name_en: "Heavy Plus Sign",
            name_ru: "Знак сложения",
            name_zh: "加号"
          },
          // 1285: ➖ (#10134)
          heavy_minus_sign: {
            code: "&#10134;",
            name_en: "Heavy Minus Sign",
            name_ru: "Знак вычитания",
            name_zh: "减号"
          },
          // 1286: ➗ (#10135)
          heavy_division_sign: {
            code: "&#10135;",
            name_en: "Heavy Division Sign",
            name_ru: "Знак деления",
            name_zh: "除号"
          },
          // 1287: ➰ (#10160)
          curly_loop: {
            code: "&#10160;",
            name_en: "Curly Loop",
            name_ru: "Фигурная петля",
            name_zh: "卷曲环"
          },
          // 1288: ➿ (#10175)
          double_curly_loop: {
            code: "&#10175;",
            name_en: "Double Curly Loop",
            name_ru: "Двойная фигурная петля",
            name_zh: "双卷曲环"
          },
          // 1289: 〽 (#12349)
          part_alternation_mark: {
            code: "&#12349;",
            name_en: "Part Alternation Mark",
            name_ru: "Символ изменения части (〽)",
            name_zh: "庵点"
          },
          // 1290: ✳ (#10035)
          eight_spoked_asterisk: {
            code: "&#10035;",
            name_en: "Eight-Spoked Asterisk",
            name_ru: "Восьмилучевая звёздочка",
            name_zh: "八轮辐星号"
          },
          // 1291: ✴ (#10036)
          eight_pointed_black_star: {
            code: "&#10036;",
            name_en: "Eight-Pointed Star",
            name_ru: "Восьмиконечная чёрная звезда",
            name_zh: "八角星"
          },
          // 1292: ❇ (#10055)
          sparkle: {
            code: "&#10055;",
            name_en: "Sparkle",
            name_ru: "Искорка",
            name_zh: "火花"
          },
          // 1293: ‼ (#8252)
          double_exclamation_mark: {
            code: "&#8252;",
            name_en: "Double Exclamation Mark",
            name_ru: "Двойной восклицательный знак",
            name_zh: "双感叹号"
          },
          // 1294: ⁉ (#8265)
          exclamation_question_mark: {
            code: "&#8265;",
            name_en: "Exclamation Question Mark",
            name_ru: "Восклицательно-вопросительный знак",
            name_zh: "感叹疑问号"
          },
          // 1295: ❓ (#10067)
          question_mark: {
            code: "&#10067;",
            name_en: "Question Mark",
            name_ru: "Вопросительный знак (красный)",
            name_zh: "问号"
          },
          // 1296: ❔ (#10068)
          white_question_mark: {
            code: "&#10068;",
            name_en: "White Question Mark",
            name_ru: "Белый вопросительный знак",
            name_zh: "白色问号"
          },
          // 1297: ❕ (#10069)
          white_exclamation_mark: {
            code: "&#10069;",
            name_en: "White Exclamation Mark",
            name_ru: "Белый восклицательный знак",
            name_zh: "白色感叹号"
          },
          // 1298: ❗ (#10071)
          exclamation_mark: {
            code: "&#10071;",
            name_en: "Heavy Exclamation Mark",
            name_ru: "Восклицательный знак (тяжёлый)",
            name_zh: "感叹号"
          },
          // 1299: 〰 (#12336)
          wavy_dash: {
            code: "&#12336;",
            name_en: "Wavy Dash",
            name_ru: "Волнистое тире",
            name_zh: "波浪型破折号"
          },
          // 1300: © (#169)
          copyright: {
            code: "&#169;",
            name_en: "Copyright",
            name_ru: "Авторское право",
            name_zh: "版权"
          },
          // 1301: ® (#174)
          registered: {
            code: "&#174;",
            name_en: "Registered",
            name_ru: "Зарегистрированный знак",
            name_zh: "注册"
          },
          // 1302: ™ (#8482)
          tm: {
            code: "&#8482;",
            name_en: "Trademark",
            name_ru: "Торговая марка",
            name_zh: "商标"
          },
          // 1303: #️⃣ (#35;&#65039;&#8419;)
          keycap_hashtag: {
            code: "&#35;&#65039;&#8419;",
            name_en: "Keycap #",
            name_ru: "Клавиша #",
            name_zh: "按键：#"
          },
          // 1304: *️⃣ (#42;&#65039;&#8419;)
          keycap_asterisk: {
            code: "&#42;&#65039;&#8419;",
            name_en: "Keycap *",
            name_ru: "Клавиша *",
            name_zh: "按键：*"
          },
          // 1305: 0️⃣ (#48;&#65039;&#8419;)
          keycap_0: {
            code: "&#48;&#65039;&#8419;",
            name_en: "Keycap 0",
            name_ru: "Клавиша 0",
            name_zh: "按键：0"
          },
          // 1306: 1️⃣ (#49;&#65039;&#8419;)
          keycap_1: {
            code: "&#49;&#65039;&#8419;",
            name_en: "Keycap 1",
            name_ru: "Клавиша 1",
            name_zh: "按键：1"
          },
          // 1307: 2️⃣ (#50;&#65039;&#8419;)
          keycap_2: {
            code: "&#50;&#65039;&#8419;",
            name_en: "Keycap 2",
            name_ru: "Клавиша 2",
            name_zh: "按键：2"
          },
          // 1308: 3️⃣ (#51;&#65039;&#8419;)
          keycap_3: {
            code: "&#51;&#65039;&#8419;",
            name_en: "Keycap 3",
            name_ru: "Клавиша 3",
            name_zh: "按键：3"
          },
          // 1309: 4️⃣ (#52;&#65039;&#8419;)
          keycap_4: {
            code: "&#52;&#65039;&#8419;",
            name_en: "Keycap 4",
            name_ru: "Клавиша 4",
            name_zh: "按键：4"
          },
          // 1310: 5️⃣ (#53;&#65039;&#8419;)
          keycap_5: {
            code: "&#53;&#65039;&#8419;",
            name_en: "Keycap 5",
            name_ru: "Клавиша 5",
            name_zh: "按键：5"
          },
          // 1311: 6️⃣ (#54;&#65039;&#8419;)
          keycap_6: {
            code: "&#54;&#65039;&#8419;",
            name_en: "Keycap 6",
            name_ru: "Клавиша 6",
            name_zh: "按键：6"
          },
          // 1312: 7️⃣ (#55;&#65039;&#8419;)
          keycap_7: {
            code: "&#55;&#65039;&#8419;",
            name_en: "Keycap 7",
            name_ru: "Клавиша 7",
            name_zh: "按键：7"
          },
          // 1313: 8️⃣ (#56;&#65039;&#8419;)
          keycap_8: {
            code: "&#56;&#65039;&#8419;",
            name_en: "Keycap 8",
            name_ru: "Клавиша 8",
            name_zh: "按键：8"
          },
          // 1314: 9️⃣ (#57;&#65039;&#8419;)
          keycap_9: {
            code: "&#57;&#65039;&#8419;",
            name_en: "Keycap 9",
            name_ru: "Клавиша 9",
            name_zh: "按键：9"
          },
          // 1315: 🔟 (#128287)
          keycap_10: {
            code: "&#128287;",
            name_en: "Keycap 10",
            name_ru: "Клавиша 10",
            name_zh: "按键：10"
          },
          // 1316: 🔠 (#128288)
          input_latin_uppercase: {
            code: "&#128288;",
            name_en: "Input Latin Uppercase",
            name_ru: "Раскладка латинских букв (прописные)",
            name_zh: "输入大写拉丁字母"
          },
          // 1317: 🔡 (#128289)
          input_latin_lowercase: {
            code: "&#128289;",
            name_en: "Input Latin Lowercase",
            name_ru: "Раскладка латинских букв (строчные)",
            name_zh: "输入小写拉丁字母"
          },
          // 1318: 🔢 (#128290)
          input_numbers: {
            code: "&#128290;",
            name_en: "Input Numbers",
            name_ru: "Цифровая раскладка",
            name_zh: "输入数字"
          },
          // 1319: 🔣 (#128291)
          input_symbols: {
            code: "&#128291;",
            name_en: "Input Symbols",
            name_ru: "Раскладка символов",
            name_zh: "输入符号"
          },
          // 1320: 🔤 (#128292)
          input_latin_letters: {
            code: "&#128292;",
            name_en: "Input Latin Letters",
            name_ru: "Раскладка латинских букв",
            name_zh: "输入拉丁字母"
          },
          // 1321: 🅰 (#127344)
          a_button: {
            code: "&#127344;",
            name_en: "A Button (Blood Type)",
            name_ru: "Кнопка A (группа крови)",
            name_zh: "A型血"
          },
          // 1322: 🆎 (#127374)
          ab_button: {
            code: "&#127374;",
            name_en: "AB Button (Blood Type)",
            name_ru: "Кнопка AB (группа крови)",
            name_zh: "AB型血"
          },
          // 1323: 🅱 (#127345)
          b_button: {
            code: "&#127345;",
            name_en: "B Button (Blood Type)",
            name_ru: "Кнопка B (группа крови)",
            name_zh: "B型血"
          },
          // 1324: 🆑 (#127377)
          cl_button: {
            code: "&#127377;",
            name_en: "CL Button",
            name_ru: "Кнопка «CL»",
            name_zh: "CL 按钮"
          },
          // 1325: 🆒 (#127378)
          cool_button: {
            code: "&#127378;",
            name_en: "Cool Button",
            name_ru: "Кнопка «COOL»",
            name_zh: "COOL 按钮"
          },
          // 1326: 🆓 (#127379)
          free_button: {
            code: "&#127379;",
            name_en: "Free Button",
            name_ru: "Кнопка «FREE»",
            name_zh: "免费"
          },
          // 1327: ℹ (#8505)
          information_source: {
            code: "&#8505;",
            name_en: "Information Source",
            name_ru: "Иконка «Информация»",
            name_zh: "信息"
          },
          // 1328: 🆔 (#127380)
          id_button: {
            code: "&#127380;",
            name_en: "ID Button",
            name_ru: "Кнопка «ID»",
            name_zh: "ID"
          },
          // 1329: Ⓜ (#9410)
          circled_m: {
            code: "&#9410;",
            name_en: "Circled M",
            name_ru: "Буква M в кружке",
            name_zh: "圆圈包围的 M"
          },
          // 1330: 🆕 (#127381)
          new_button: {
            code: "&#127381;",
            name_en: "NEW Button",
            name_ru: "Кнопка «NEW»",
            name_zh: "NEW 按钮"
          },
          // 1331: 🆖 (#127382)
          ng_button: {
            code: "&#127382;",
            name_en: "NG Button",
            name_ru: "Кнопка «NG»",
            name_zh: "NG 按钮"
          },
          // 1332: 🅾 (#127358)
          o_button: {
            code: "&#127358;",
            name_en: "O Button (Blood Type)",
            name_ru: "Кнопка O (группа крови)",
            name_zh: "O型血"
          },
          // 1333: 🆗 (#127383)
          ok_button: {
            code: "&#127383;",
            name_en: "OK Button",
            name_ru: "Кнопка «OK»",
            name_zh: "OK 按钮"
          },
          // 1334: 🅿 (#127359)
          p_button: {
            code: "&#127359;",
            name_en: "P Button (Parking)",
            name_ru: "Кнопка «P» (парковка)",
            name_zh: "停车按钮"
          },
          // 1335: 🆘 (#127384)
          sos_button: {
            code: "&#127384;",
            name_en: "SOS Button",
            name_ru: "Кнопка «SOS»",
            name_zh: "SOS 按钮"
          },
          // 1336: 🆙 (#127385)
          up_button: {
            code: "&#127385;",
            name_en: "UP Button",
            name_ru: "Кнопка «UP»",
            name_zh: "UP 按钮"
          },
          // 1337: 🆚 (#127386)
          vs_button: {
            code: "&#127386;",
            name_en: "VS Button",
            name_ru: "Кнопка «VS»",
            name_zh: "VS 按钮"
          },
          // 1338: 🈁 (#127489)
          japanese_here_button: {
            code: "&#127489;",
            name_en: "Japanese “Here” Button",
            name_ru: "Кнопка «Здесь» (на японском)",
            name_zh: "日文的“这里”按钮"
          },
          // 1339: 🈂 (#127490)
          japanese_service_charge_button: {
            code: "&#127490;",
            name_en: "Japanese Service Charge Button",
            name_ru: "Кнопка «Плата за обслуживание»",
            name_zh: "日文的“服务费”按钮"
          },
          // 1340: 🈷 (#127543)
          japanese_monthly_amount_button: {
            code: "&#127543;",
            name_en: "Japanese “Monthly Amount” Button",
            name_ru: "Кнопка «Ежемесячная сумма»",
            name_zh: "“月”字按钮"
          },
          // 1341: 🈶 (#127542)
          japanese_not_free_of_charge_button: {
            code: "&#127542;",
            name_en: "Japanese “Not Free of Charge” Button",
            name_ru: "Кнопка «Платно»",
            name_zh: "“有”字按钮"
          },
          // 1342: 🈯 (#127535)
          japanese_reserved_button: {
            code: "&#127535;",
            name_en: "Japanese “Reserved” Button",
            name_ru: "Кнопка «Зарезервировано»",
            name_zh: "“指”字按钮"
          },
          // 1343: 🉐 (#127568)
          japanese_bargain_button: {
            code: "&#127568;",
            name_en: "Japanese “Bargain” Button",
            name_ru: "Кнопка «Выгодно»",
            name_zh: "“得”字按钮"
          },
          // 1344: 🈹 (#127545)
          japanese_discount_button: {
            code: "&#127545;",
            name_en: "Japanese “Discount” Button",
            name_ru: "Кнопка «Скидка»",
            name_zh: "“割”字按钮"
          },
          // 1345: 🈚 (#127514)
          japanese_free_of_charge_button: {
            code: "&#127514;",
            name_en: "Japanese “Free of Charge” Button",
            name_ru: "Кнопка «Бесплатно»",
            name_zh: "“无”字按钮"
          },
          // 1346: 🈲 (#127538)
          japanese_prohibited_button: {
            code: "&#127538;",
            name_en: "Japanese “Prohibited” Button",
            name_ru: "Кнопка «Запрещено»",
            name_zh: "“禁”字按钮"
          },
          // 1347: 🉑 (#127569)
          japanese_acceptable_button: {
            code: "&#127569;",
            name_en: "Japanese “Acceptable” Button",
            name_ru: "Кнопка «Приемлемо»",
            name_zh: "“可”字按钮"
          },
          // 1348: 🈸 (#127544)
          japanese_application_button: {
            code: "&#127544;",
            name_en: "Japanese “Application” Button",
            name_ru: "Кнопка «Заявка»",
            name_zh: "“申”字按钮"
          },
          // 1349: 🈴 (#127540)
          japanese_passing_grade_button: {
            code: "&#127540;",
            name_en: "Japanese “Passing Grade” Button",
            name_ru: "Кнопка «Сдано»",
            name_zh: "“合”字按钮"
          },
          // 1350: 🈳 (#127539)
          japanese_vacancy_button: {
            code: "&#127539;",
            name_en: "Japanese “Vacancy” Button",
            name_ru: "Кнопка «Свободно»",
            name_zh: "“空”字按钮"
          },
          // 1351: ㊗ (#12951)
          japanese_congratulations_button: {
            code: "&#12951;",
            name_en: "Japanese “Congratulations” Button",
            name_ru: "Кнопка «Поздравляем»",
            name_zh: "“祝”字按钮"
          },
          // 1352: ㊙ (#12953)
          japanese_secret_button: {
            code: "&#12953;",
            name_en: "Japanese “Secret” Button",
            name_ru: "Кнопка «Секрет»",
            name_zh: "“秘”字按钮"
          },
          // 1353: 🈺 (#127546)
          japanese_open_for_business_button: {
            code: "&#127546;",
            name_en: "Japanese “Open for Business” Button",
            name_ru: "Кнопка «Открыто»",
            name_zh: "“营”字按钮"
          },
          // 1354: 🈵 (#127541)
          japanese_no_vacancy_button: {
            code: "&#127541;",
            name_en: "Japanese “No Vacancy” Button",
            name_ru: "Кнопка «Мест нет»",
            name_zh: "“满”字按钮"
          },
          // 1355: 🔴 (#128308)
          red_circle: {
            code: "&#128308;",
            name_en: "Red Circle",
            name_ru: "Красный круг",
            name_zh: "红色圆"
          },
          // 1356: 🔵 (#128309)
          blue_circle: {
            code: "&#128309;",
            name_en: "Blue Circle",
            name_ru: "Синий круг",
            name_zh: "蓝色圆"
          },
          // 1357: ⚪ (#9898)
          white_circle: {
            code: "&#9898;",
            name_en: "White Circle",
            name_ru: "Белый круг",
            name_zh: "白色圆"
          },
          // 1358: ⚫ (#9899)
          black_circle: {
            code: "&#9899;",
            name_en: "Black Circle",
            name_ru: "Чёрный круг",
            name_zh: "黑色圆"
          },
          // 1359: ⬜ (#11036)
          white_large_square: {
            code: "&#11036;",
            name_en: "White Large Square",
            name_ru: "Большой белый квадрат",
            name_zh: "白色大方块"
          },
          // 1360: ⬛ (#11035)
          black_large_square: {
            code: "&#11035;",
            name_en: "Black Large Square",
            name_ru: "Большой чёрный квадрат",
            name_zh: "黑色大方块"
          },
          // 1361: ◼ (#9724)
          black_medium_square: {
            code: "&#9724;",
            name_en: "Black Medium Square",
            name_ru: "Средний чёрный квадрат",
            name_zh: "黑色中方块"
          },
          // 1362: ◻ (#9723)
          white_medium_square: {
            code: "&#9723;",
            name_en: "White Medium Square",
            name_ru: "Средний белый квадрат",
            name_zh: "白色中方块"
          },
          // 1363: ◽ (#9725)
          white_medium_small_square: {
            code: "&#9725;",
            name_en: "White Medium-Small Square",
            name_ru: "Средне-малый белый квадрат",
            name_zh: "白色中小方块"
          },
          // 1364: ◾ (#9726)
          black_medium_small_square: {
            code: "&#9726;",
            name_en: "Black Medium-Small Square",
            name_ru: "Средне-малый чёрный квадрат",
            name_zh: "黑色中小方块"
          },
          // 1365: ▫ (#9643)
          white_small_square: {
            code: "&#9643;",
            name_en: "White Small Square",
            name_ru: "Малый белый квадрат",
            name_zh: "白色小方块"
          },
          // 1366: ▪ (#9642)
          black_small_square: {
            code: "&#9642;",
            name_en: "Black Small Square",
            name_ru: "Малый чёрный квадрат",
            name_zh: "黑色小方块"
          },
          // 1367: 🔶 (#128310)
          large_orange_diamond: {
            code: "&#128310;",
            name_en: "Large Orange Diamond",
            name_ru: "Большой оранжевый ромб",
            name_zh: "橙色大菱形"
          },
          // 1368: 🔷 (#128311)
          large_blue_diamond: {
            code: "&#128311;",
            name_en: "Large Blue Diamond",
            name_ru: "Большой синий ромб",
            name_zh: "蓝色大菱形"
          },
          // 1369: 🔸 (#128312)
          small_orange_diamond: {
            code: "&#128312;",
            name_en: "Small Orange Diamond",
            name_ru: "Малый оранжевый ромб",
            name_zh: "橙色小菱形"
          },
          // 1370: 🔹 (#128313)
          small_blue_diamond: {
            code: "&#128313;",
            name_en: "Small Blue Diamond",
            name_ru: "Малый синий ромб",
            name_zh: "蓝色小菱形"
          },
          // 1371: 🔺 (#128314)
          small_red_triangle: {
            code: "&#128314;",
            name_en: "Small Red Triangle",
            name_ru: "Малый красный треугольник (вверх)",
            name_zh: "红色正三角"
          },
          // 1372: 🔻 (#128315)
          small_red_triangle_down: {
            code: "&#128315;",
            name_en: "Small Red Triangle Down",
            name_ru: "Малый красный треугольник (вниз)",
            name_zh: "红色倒三角"
          },
          // 1373: 💠 (#128160)
          diamond_with_a_dot: {
            code: "&#128160;",
            name_en: "Diamond with a Dot",
            name_ru: "Ромб с точкой",
            name_zh: "带圆点的菱形"
          },
          // 1374: 🔘 (#128280)
          radio_button: {
            code: "&#128280;",
            name_en: "Radio Button",
            name_ru: "Радиокнопка",
            name_zh: "单选按钮"
          },
          // 1375: 🔲 (#128306)
          black_square_button: {
            code: "&#128306;",
            name_en: "Black Square Button",
            name_ru: "Чёрная квадратная кнопка",
            name_zh: "黑色方形按钮"
          },
          // 1376: 🔳 (#128307)
          white_square_button: {
            code: "&#128307;",
            name_en: "White Square Button",
            name_ru: "Белая квадратная кнопка",
            name_zh: "白色方形按钮"
          }
        }
      },
      flags:{
        name_en:'Flags',
        name_ru:'Флаги',
        values:{
          checkered_flag: {
            code: "&#127937;",
            name_en: "Chequered Flag",
            name_ru: "Клетчатый флаг",
            name_zh: "终点旗"
          },
          triangular_flag: {
            code: "&#128681;",
            name_en: "Triangular Flag on Post",
            name_ru: "Треугольный флаг на мачте",
            name_zh: "三角旗"
          },
          crossed_flags: {
            code: "&#127884;",
            name_en: "Crossed Flags",
            name_ru: "Перекрещенные флаги",
            name_zh: "交叉旗"
          },
          black_flag: {
            code: "&#127988;",
            name_en: "Black Flag",
            name_ru: "Чёрный флаг",
            name_zh: "举黑旗"
          },
          white_flag: {
            code: "&#127987;",
            name_en: "White Flag",
            name_ru: "Белый флаг",
            name_zh: "举白旗"
          },
          rainbow_flag: {
            code: "&#127987;&#65039;&#8205;&#127752;",
            name_en: "Rainbow Flag",
            name_ru: "Радужный флаг",
            name_zh: "彩虹旗"
          },
          pirate_flag: {
            code: "&#127988;&#8205;&#9760;&#65039;",
            name_en: "Pirate Flag",
            name_ru: "Пиратский флаг",
            name_zh: "海盗旗"
          },
        
          // Ниже — национальные флаги (ISO-коды)
          flag_ac: {
            code: "&#127462;&#127464;",
            name_en: "Flag: Ascension Island",
            name_ru: "Флаг: Остров Вознесения",
            name_zh: "旗帜：阿森松岛"
          },
          flag_ad: {
            code: "&#127462;&#127465;",
            name_en: "Flag: Andorra",
            name_ru: "Флаг: Андорра",
            name_zh: "旗帜：安道尔"
          },
          flag_ae: {
            code: "&#127462;&#127466;",
            name_en: "Flag: United Arab Emirates",
            name_ru: "Флаг: ОАЭ",
            name_zh: "旗帜：阿拉伯联合酋长国"
          },
          flag_af: {
            code: "&#127462;&#127467;",
            name_en: "Flag: Afghanistan",
            name_ru: "Флаг: Афганистан",
            name_zh: "旗帜：阿富汗"
          },
          flag_ag: {
            code: "&#127462;&#127468;",
            name_en: "Flag: Antigua & Barbuda",
            name_ru: "Флаг: Антигуа и Барбуда",
            name_zh: "旗帜：安提瓜和巴布达"
          },
          flag_ai: {
            code: "&#127462;&#127470;",
            name_en: "Flag: Anguilla",
            name_ru: "Флаг: Ангилья",
            name_zh: "旗帜：安圭拉"
          },
          flag_al: {
            code: "&#127462;&#127473;",
            name_en: "Flag: Albania",
            name_ru: "Флаг: Албания",
            name_zh: "旗帜：阿尔巴尼亚"
          },
          flag_am: {
            code: "&#127462;&#127474;",
            name_en: "Flag: Armenia",
            name_ru: "Флаг: Армения",
            name_zh: "旗帜：亚美尼亚"
          },
          flag_ao: {
            code: "&#127462;&#127476;",
            name_en: "Flag: Angola",
            name_ru: "Флаг: Ангола",
            name_zh: "旗帜：安哥拉"
          },
          flag_aq: {
            code: "&#127462;&#127478;",
            name_en: "Flag: Antarctica",
            name_ru: "Флаг: Антарктика",
            name_zh: "旗帜：南极洲"
          },
          flag_ar: {
            code: "&#127462;&#127479;",
            name_en: "Flag: Argentina",
            name_ru: "Флаг: Аргентина",
            name_zh: "旗帜：阿根廷"
          },
          flag_as: {
            code: "&#127462;&#127480;",
            name_en: "Flag: American Samoa",
            name_ru: "Флаг: Американское Самоа",
            name_zh: "旗帜：美属萨摩亚"
          },
          flag_at: {
            code: "&#127462;&#127481;",
            name_en: "Flag: Austria",
            name_ru: "Флаг: Австрия",
            name_zh: "旗帜：奥地利"
          },
          flag_au: {
            code: "&#127462;&#127482;",
            name_en: "Flag: Australia",
            name_ru: "Флаг: Австралия",
            name_zh: "旗帜：澳大利亚"
          },
          flag_aw: {
            code: "&#127462;&#127484;",
            name_en: "Flag: Aruba",
            name_ru: "Флаг: Аруба",
            name_zh: "旗帜：阿鲁巴"
          },
          flag_ax: {
            code: "&#127462;&#127485;",
            name_en: "Flag: Åland Islands",
            name_ru: "Флаг: Аландские острова",
            name_zh: "旗帜：奥兰群岛"
          },
          flag_az: {
            code: "&#127462;&#127487;",
            name_en: "Flag: Azerbaijan",
            name_ru: "Флаг: Азербайджан",
            name_zh: "旗帜：阿塞拜疆"
          },
          flag_ba: {
            code: "&#127463;&#127462;",
            name_en: "Flag: Bosnia & Herzegovina",
            name_ru: "Флаг: Босния и Герцеговина",
            name_zh: "旗帜：波斯尼亚和黑塞哥维那"
          },
          flag_bb: {
            code: "&#127463;&#127463;",
            name_en: "Flag: Barbados",
            name_ru: "Флаг: Барбадос",
            name_zh: "旗帜：巴巴多斯"
          },
          flag_bd: {
            code: "&#127463;&#127465;",
            name_en: "Flag: Bangladesh",
            name_ru: "Флаг: Бангладеш",
            name_zh: "旗帜：孟加拉国"
          },
          flag_be: {
            code: "&#127463;&#127466;",
            name_en: "Flag: Belgium",
            name_ru: "Флаг: Бельгия",
            name_zh: "旗帜：比利时"
          },
          flag_bf: {
            code: "&#127463;&#127467;",
            name_en: "Flag: Burkina Faso",
            name_ru: "Флаг: Буркина-Фасо",
            name_zh: "旗帜：布基纳法索"
          },
          flag_bg: {
            code: "&#127463;&#127468;",
            name_en: "Flag: Bulgaria",
            name_ru: "Флаг: Болгария",
            name_zh: "旗帜：保加利亚"
          },
          flag_bh: {
            code: "&#127463;&#127469;",
            name_en: "Flag: Bahrain",
            name_ru: "Флаг: Бахрейн",
            name_zh: "旗帜：巴林"
          },
          flag_bi: {
            code: "&#127463;&#127470;",
            name_en: "Flag: Burundi",
            name_ru: "Флаг: Бурунди",
            name_zh: "旗帜：布隆迪"
          },
          flag_bj: {
            code: "&#127463;&#127471;",
            name_en: "Flag: Benin",
            name_ru: "Флаг: Бенин",
            name_zh: "旗帜：贝宁"
          },
          flag_bl: {
            code: "&#127463;&#127473;",
            name_en: "Flag: St. Barthélemy",
            name_ru: "Флаг: Сен-Бартельми",
            name_zh: "旗帜：圣巴泰勒米"
          },
          flag_bm: {
            code: "&#127463;&#127474;",
            name_en: "Flag: Bermuda",
            name_ru: "Флаг: Бермуды",
            name_zh: "旗帜：百慕大"
          },
          flag_bn: {
            code: "&#127463;&#127475;",
            name_en: "Flag: Brunei",
            name_ru: "Флаг: Бруней",
            name_zh: "旗帜：文莱"
          },
          flag_bo: {
            code: "&#127463;&#127476;",
            name_en: "Flag: Bolivia",
            name_ru: "Флаг: Боливия",
            name_zh: "旗帜：玻利维亚"
          },
          flag_bq: {
            code: "&#127463;&#127478;",
            name_en: "Flag: Caribbean Netherlands",
            name_ru: "Флаг: Бонэйр, Синт-Эстатиус и Саба",
            name_zh: "旗帜：荷属加勒比区"
          },
          flag_br: {
            code: "&#127463;&#127479;",
            name_en: "Flag: Brazil",
            name_ru: "Флаг: Бразилия",
            name_zh: "旗帜：巴西"
          },
          flag_bs: {
            code: "&#127463;&#127480;",
            name_en: "Flag: Bahamas",
            name_ru: "Флаг: Багамы",
            name_zh: "旗帜：巴哈马"
          },
          flag_bt: {
            code: "&#127463;&#127481;",
            name_en: "Flag: Bhutan",
            name_ru: "Флаг: Бутан",
            name_zh: "旗帜：不丹"
          },
          flag_bv: {
            code: "&#127463;&#127483;",
            name_en: "Flag: Bouvet Island",
            name_ru: "Флаг: Остров Буве",
            name_zh: "旗帜：布韦岛"
          },
          flag_bw: {
            code: "&#127463;&#127484;",
            name_en: "Flag: Botswana",
            name_ru: "Флаг: Ботсвана",
            name_zh: "旗帜：博茨瓦纳"
          },
          flag_by: {
            code: "&#127463;&#127486;",
            name_en: "Flag: Belarus",
            name_ru: "Флаг: Беларусь",
            name_zh: "旗帜：白俄罗斯"
          },
          flag_bz: {
            code: "&#127463;&#127487;",
            name_en: "Flag: Belize",
            name_ru: "Флаг: Белиз",
            name_zh: "旗帜：伯利兹"
          },
          flag_ca: {
            code: "&#127464;&#127462;",
            name_en: "Flag: Canada",
            name_ru: "Флаг: Канада",
            name_zh: "旗帜：加拿大"
          },
          flag_cc: {
            code: "&#127464;&#127464;",
            name_en: "Flag: Cocos (Keeling) Islands",
            name_ru: "Флаг: Кокосовые острова",
            name_zh: "旗帜：科科斯（基林）群岛"
          },
          flag_cd: {
            code: "&#127464;&#127465;",
            name_en: "Flag: Congo - Kinshasa",
            name_ru: "Флаг: ДР Конго",
            name_zh: "旗帜：刚果（金）"
          },
          flag_cf: {
            code: "&#127464;&#127467;",
            name_en: "Flag: Central African Republic",
            name_ru: "Флаг: ЦАР",
            name_zh: "旗帜：中非共和国"
          },
          flag_cg: {
            code: "&#127464;&#127468;",
            name_en: "Flag: Congo - Brazzaville",
            name_ru: "Флаг: Республика Конго",
            name_zh: "旗帜：刚果（布）"
          },
          flag_ch: {
            code: "&#127464;&#127469;",
            name_en: "Flag: Switzerland",
            name_ru: "Флаг: Швейцария",
            name_zh: "旗帜：瑞士"
          },
          flag_ci: {
            code: "&#127464;&#127470;",
            name_en: "Flag: Côte d’Ivoire",
            name_ru: "Флаг: Кот-д’Ивуар",
            name_zh: "旗帜：科特迪瓦"
          },
          flag_ck: {
            code: "&#127464;&#127472;",
            name_en: "Flag: Cook Islands",
            name_ru: "Флаг: Острова Кука",
            name_zh: "旗帜：库克群岛"
          },
          flag_cl: {
            code: "&#127464;&#127473;",
            name_en: "Flag: Chile",
            name_ru: "Флаг: Чили",
            name_zh: "旗帜：智利"
          },
          flag_cm: {
            code: "&#127464;&#127474;",
            name_en: "Flag: Cameroon",
            name_ru: "Флаг: Камерун",
            name_zh: "旗帜：喀麦隆"
          },
          flag_cn: {
            code: "&#127464;&#127475;",
            name_en: "Flag: China",
            name_ru: "Флаг: Китай",
            name_zh: "旗帜：中国"
          },
          flag_co: {
            code: "&#127464;&#127476;",
            name_en: "Flag: Colombia",
            name_ru: "Флаг: Колумбия",
            name_zh: "旗帜：哥伦比亚"
          },
          flag_cp: {
            code: "&#127464;&#127477;",
            name_en: "Flag: Clipperton Island",
            name_ru: "Флаг: Остров Клиппертон",
            name_zh: "旗帜：克利珀顿岛"
          },
          flag_cr: {
            code: "&#127464;&#127479;",
            name_en: "Flag: Costa Rica",
            name_ru: "Флаг: Коста-Рика",
            name_zh: "旗帜：哥斯达黎加"
          },
          flag_cu: {
            code: "&#127464;&#127482;",
            name_en: "Flag: Cuba",
            name_ru: "Флаг: Куба",
            name_zh: "旗帜：古巴"
          },
          flag_cv: {
            code: "&#127464;&#127483;",
            name_en: "Flag: Cape Verde",
            name_ru: "Флаг: Кабо-Верде",
            name_zh: "旗帜：佛得角"
          },
          flag_cw: {
            code: "&#127464;&#127484;",
            name_en: "Flag: Curaçao",
            name_ru: "Флаг: Кюрасао",
            name_zh: "旗帜：库拉索"
          },
          flag_cx: {
            code: "&#127464;&#127485;",
            name_en: "Flag: Christmas Island",
            name_ru: "Флаг: Остров Рождества",
            name_zh: "旗帜：圣诞岛"
          },
          flag_cy: {
            code: "&#127464;&#127486;",
            name_en: "Flag: Cyprus",
            name_ru: "Флаг: Кипр",
            name_zh: "旗帜：塞浦路斯"
          },
          flag_cz: {
            code: "&#127464;&#127487;",
            name_en: "Flag: Czechia",
            name_ru: "Флаг: Чехия",
            name_zh: "旗帜：捷克"
          },
          flag_de: {
            code: "&#127465;&#127466;",
            name_en: "Flag: Germany",
            name_ru: "Флаг: Германия",
            name_zh: "旗帜：德国"
          },
          flag_dg: {
            code: "&#127465;&#127468;",
            name_en: "Flag: Diego Garcia",
            name_ru: "Флаг: Диего-Гарсия",
            name_zh: "旗帜：迪戈加西亚岛"
          },
          flag_dj: {
            code: "&#127465;&#127471;",
            name_en: "Flag: Djibouti",
            name_ru: "Флаг: Джибути",
            name_zh: "旗帜：吉布提"
          },
          flag_dk: {
            code: "&#127465;&#127472;",
            name_en: "Flag: Denmark",
            name_ru: "Флаг: Дания",
            name_zh: "旗帜：丹麦"
          },
          flag_dm: {
            code: "&#127465;&#127474;",
            name_en: "Flag: Dominica",
            name_ru: "Флаг: Доминика",
            name_zh: "旗帜：多米尼克"
          },
          flag_do: {
            code: "&#127465;&#127476;",
            name_en: "Flag: Dominican Republic",
            name_ru: "Флаг: Доминиканская Республика",
            name_zh: "旗帜：多米尼加共和国"
          },
          flag_dz: {
            code: "&#127465;&#127487;",
            name_en: "Flag: Algeria",
            name_ru: "Флаг: Алжир",
            name_zh: "旗帜：阿尔及利亚"
          },
          flag_ea: {
            code: "&#127466;&#127462;",
            name_en: "Flag: Ceuta & Melilla",
            name_ru: "Флаг: Сеута и Мелилья",
            name_zh: "旗帜：休达及梅利利亚"
          },
          flag_ec: {
            code: "&#127466;&#127464;",
            name_en: "Flag: Ecuador",
            name_ru: "Флаг: Эквадор",
            name_zh: "旗帜：厄瓜多尔"
          },
          flag_ee: {
            code: "&#127466;&#127466;",
            name_en: "Flag: Estonia",
            name_ru: "Флаг: Эстония",
            name_zh: "旗帜：爱沙尼亚"
          },
          flag_eg: {
            code: "&#127466;&#127468;",
            name_en: "Flag: Egypt",
            name_ru: "Флаг: Египет",
            name_zh: "旗帜：埃及"
          },
          flag_eh: {
            code: "&#127466;&#127469;",
            name_en: "Flag: Western Sahara",
            name_ru: "Флаг: Западная Сахара",
            name_zh: "旗帜：西撒哈拉"
          },
          flag_er: {
            code: "&#127466;&#127479;",
            name_en: "Flag: Eritrea",
            name_ru: "Флаг: Эритрея",
            name_zh: "旗帜：厄立特里亚"
          },
          flag_es: {
            code: "&#127466;&#127480;",
            name_en: "Flag: Spain",
            name_ru: "Флаг: Испания",
            name_zh: "旗帜：西班牙"
          },
          flag_et: {
            code: "&#127466;&#127481;",
            name_en: "Flag: Ethiopia",
            name_ru: "Флаг: Эфиопия",
            name_zh: "旗帜：埃塞俄比亚"
          },
          flag_eu: {
            code: "&#127466;&#127482;",
            name_en: "Flag: European Union",
            name_ru: "Флаг: Европейский союз",
            name_zh: "旗帜：欧盟"
          },
          flag_fi: {
            code: "&#127467;&#127470;",
            name_en: "Flag: Finland",
            name_ru: "Флаг: Финляндия",
            name_zh: "旗帜：芬兰"
          },
          flag_fj: {
            code: "&#127467;&#127471;",
            name_en: "Flag: Fiji",
            name_ru: "Флаг: Фиджи",
            name_zh: "旗帜：斐济"
          },
          flag_fk: {
            code: "&#127467;&#127472;",
            name_en: "Flag: Falkland Islands",
            name_ru: "Флаг: Фолклендские острова",
            name_zh: "旗帜：福克兰群岛"
          },
          flag_fm: {
            code: "&#127467;&#127474;",
            name_en: "Flag: Micronesia",
            name_ru: "Флаг: Федеративные Штаты Микронезии",
            name_zh: "旗帜：密克罗尼西亚"
          },
          flag_fo: {
            code: "&#127467;&#127476;",
            name_en: "Flag: Faroe Islands",
            name_ru: "Флаг: Фарерские острова",
            name_zh: "旗帜：法罗群岛"
          },
          flag_fr: {
            code: "&#127467;&#127479;",
            name_en: "Flag: France",
            name_ru: "Флаг: Франция",
            name_zh: "旗帜：法国"
          },
          flag_ga: {
            code: "&#127468;&#127462;",
            name_en: "Flag: Gabon",
            name_ru: "Флаг: Габон",
            name_zh: "旗帜：加蓬"
          },
          flag_gb: {
            code: "&#127468;&#127463;",
            name_en: "Flag: United Kingdom",
            name_ru: "Флаг: Великобритания",
            name_zh: "旗帜：英国"
          },
          flag_gd: {
            code: "&#127468;&#127465;",
            name_en: "Flag: Grenada",
            name_ru: "Флаг: Гренада",
            name_zh: "旗帜：格林纳达"
          },
          flag_ge: {
            code: "&#127468;&#127466;",
            name_en: "Flag: Georgia",
            name_ru: "Флаг: Грузия",
            name_zh: "旗帜：格鲁吉亚"
          },
          flag_gf: {
            code: "&#127468;&#127467;",
            name_en: "Flag: French Guiana",
            name_ru: "Флаг: Французская Гвиана",
            name_zh: "旗帜：法属圭亚那"
          },
          flag_gg: {
            code: "&#127468;&#127468;",
            name_en: "Flag: Guernsey",
            name_ru: "Флаг: Гернси",
            name_zh: "旗帜：根西岛"
          },
          flag_gh: {
            code: "&#127468;&#127469;",
            name_en: "Flag: Ghana",
            name_ru: "Флаг: Гана",
            name_zh: "旗帜：加纳"
          },
          flag_gi: {
            code: "&#127468;&#127470;",
            name_en: "Flag: Gibraltar",
            name_ru: "Флаг: Гибралтар",
            name_zh: "旗帜：直布罗陀"
          },
          flag_gl: {
            code: "&#127468;&#127473;",
            name_en: "Flag: Greenland",
            name_ru: "Флаг: Гренландия",
            name_zh: "旗帜：格陵兰"
          },
          flag_gm: {
            code: "&#127468;&#127474;",
            name_en: "Flag: Gambia",
            name_ru: "Флаг: Гамбия",
            name_zh: "旗帜：冈比亚"
          },
          flag_gn: {
            code: "&#127468;&#127475;",
            name_en: "Flag: Guinea",
            name_ru: "Флаг: Гвинея",
            name_zh: "旗帜：几内亚"
          },
          flag_gp: {
            code: "&#127468;&#127477;",
            name_en: "Flag: Guadeloupe",
            name_ru: "Флаг: Гваделупа",
            name_zh: "旗帜：瓜德罗普"
          },
          flag_gq: {
            code: "&#127468;&#127478;",
            name_en: "Flag: Equatorial Guinea",
            name_ru: "Флаг: Экваториальная Гвинея",
            name_zh: "旗帜：赤道几内亚"
          },
          flag_gr: {
            code: "&#127468;&#127479;",
            name_en: "Flag: Greece",
            name_ru: "Флаг: Греция",
            name_zh: "旗帜：希腊"
          },
          flag_gs: {
            code: "&#127468;&#127480;",
            name_en: "Flag: South Georgia & South Sandwich Islands",
            name_ru: "Флаг: Юж. Георгия и Юж. Сандвичевы Острова",
            name_zh: "旗帜：南乔治亚和南桑威奇群岛"
          },
          flag_gt: {
            code: "&#127468;&#127481;",
            name_en: "Flag: Guatemala",
            name_ru: "Флаг: Гватемала",
            name_zh: "旗帜：危地马拉"
          },
          flag_gu: {
            code: "&#127468;&#127482;",
            name_en: "Flag: Guam",
            name_ru: "Флаг: Гуам",
            name_zh: "旗帜：关岛"
          },
          flag_gw: {
            code: "&#127468;&#127484;",
            name_en: "Flag: Guinea-Bissau",
            name_ru: "Флаг: Гвинея-Бисау",
            name_zh: "旗帜：几内亚比绍"
          },
          flag_gy: {
            code: "&#127468;&#127486;",
            name_en: "Flag: Guyana",
            name_ru: "Флаг: Гайана",
            name_zh: "旗帜：圭亚那"
          },
          flag_hk: {
            code: "&#127469;&#127472;",
            name_en: "Flag: Hong Kong SAR China",
            name_ru: "Флаг: Гонконг (САР)",
            name_zh: "旗帜：中国香港特别行政区"
          },
          flag_hm: {
            code: "&#127469;&#127474;",
            name_en: "Flag: Heard & McDonald Islands",
            name_ru: "Флаг: Острова Херд и Макдональд",
            name_zh: "旗帜：赫德岛和麦克唐纳群岛"
          },
          flag_hn: {
            code: "&#127469;&#127475;",
            name_en: "Flag: Honduras",
            name_ru: "Флаг: Гондурас",
            name_zh: "旗帜：洪都拉斯"
          },
          flag_hr: {
            code: "&#127469;&#127479;",
            name_en: "Flag: Croatia",
            name_ru: "Флаг: Хорватия",
            name_zh: "旗帜：克罗地亚"
          },
          flag_ht: {
            code: "&#127469;&#127481;",
            name_en: "Flag: Haiti",
            name_ru: "Флаг: Гаити",
            name_zh: "旗帜：海地"
          },
          flag_hu: {
            code: "&#127469;&#127482;",
            name_en: "Flag: Hungary",
            name_ru: "Флаг: Венгрия",
            name_zh: "旗帜：匈牙利"
          },
          flag_ic: {
            code: "&#127470;&#127464;",
            name_en: "Flag: Canary Islands",
            name_ru: "Флаг: Канарские острова",
            name_zh: "旗帜：加纳利群岛"
          },
          flag_id: {
            code: "&#127470;&#127465;",
            name_en: "Flag: Indonesia",
            name_ru: "Флаг: Индонезия",
            name_zh: "旗帜：印度尼西亚"
          },
          flag_ie: {
            code: "&#127470;&#127466;",
            name_en: "Flag: Ireland",
            name_ru: "Флаг: Ирландия",
            name_zh: "旗帜：爱尔兰"
          },
          flag_il: {
            code: "&#127470;&#127473;",
            name_en: "Flag: Israel",
            name_ru: "Флаг: Израиль",
            name_zh: "旗帜：以色列"
          },
          flag_im: {
            code: "&#127470;&#127474;",
            name_en: "Flag: Isle of Man",
            name_ru: "Флаг: Остров Мэн",
            name_zh: "旗帜：马恩岛"
          },
          flag_in: {
            code: "&#127470;&#127475;",
            name_en: "Flag: India",
            name_ru: "Флаг: Индия",
            name_zh: "旗帜：印度"
          },
          flag_io: {
            code: "&#127470;&#127476;",
            name_en: "Flag: British Indian Ocean Territory",
            name_ru: "Флаг: Британская территория в Индийском океане",
            name_zh: "旗帜：英属印度洋领地"
          },
          flag_iq: {
            code: "&#127470;&#127478;",
            name_en: "Flag: Iraq",
            name_ru: "Флаг: Ирак",
            name_zh: "旗帜：伊拉克"
          },
          flag_ir: {
            code: "&#127470;&#127479;",
            name_en: "Flag: Iran",
            name_ru: "Флаг: Иран",
            name_zh: "旗帜：伊朗"
          },
          flag_is: {
            code: "&#127470;&#127480;",
            name_en: "Flag: Iceland",
            name_ru: "Флаг: Исландия",
            name_zh: "旗帜：冰岛"
          },
          flag_it: {
            code: "&#127470;&#127481;",
            name_en: "Flag: Italy",
            name_ru: "Флаг: Италия",
            name_zh: "旗帜：意大利"
          },
          flag_je: {
            code: "&#127471;&#127466;",
            name_en: "Flag: Jersey",
            name_ru: "Флаг: Джерси",
            name_zh: "旗帜：泽西岛"
          },
          flag_jm: {
            code: "&#127471;&#127474;",
            name_en: "Flag: Jamaica",
            name_ru: "Флаг: Ямайка",
            name_zh: "旗帜：牙买加"
          },
          flag_jo: {
            code: "&#127471;&#127476;",
            name_en: "Flag: Jordan",
            name_ru: "Флаг: Иордания",
            name_zh: "旗帜：约旦"
          },
          flag_jp: {
            code: "&#127471;&#127477;",
            name_en: "Flag: Japan",
            name_ru: "Флаг: Япония",
            name_zh: "旗帜：日本"
          },
          flag_ke: {
            code: "&#127472;&#127466;",
            name_en: "Flag: Kenya",
            name_ru: "Флаг: Кения",
            name_zh: "旗帜：肯尼亚"
          },
          flag_kg: {
            code: "&#127472;&#127468;",
            name_en: "Flag: Kyrgyzstan",
            name_ru: "Флаг: Киргизия (Кыргызстан)",
            name_zh: "旗帜：吉尔吉斯斯坦"
          },
          flag_kh: {
            code: "&#127472;&#127469;",
            name_en: "Flag: Cambodia",
            name_ru: "Флаг: Камбоджа",
            name_zh: "旗帜：柬埔寨"
          },
          flag_ki: {
            code: "&#127472;&#127470;",
            name_en: "Flag: Kiribati",
            name_ru: "Флаг: Кирибати",
            name_zh: "旗帜：基里巴斯"
          },
          flag_km: {
            code: "&#127472;&#127474;",
            name_en: "Flag: Comoros",
            name_ru: "Флаг: Коморы",
            name_zh: "旗帜：科摩罗"
          },
          flag_kn: {
            code: "&#127472;&#127475;",
            name_en: "Flag: St. Kitts & Nevis",
            name_ru: "Флаг: Сент-Китс и Невис",
            name_zh: "旗帜：圣基茨和尼维斯"
          },
          flag_kp: {
            code: "&#127472;&#127477;",
            name_en: "Flag: North Korea",
            name_ru: "Флаг: Северная Корея",
            name_zh: "旗帜：朝鲜"
          },
          flag_kr: {
            code: "&#127472;&#127479;",
            name_en: "Flag: South Korea",
            name_ru: "Флаг: Южная Корея",
            name_zh: "旗帜：韩国"
          },
          flag_kw: {
            code: "&#127472;&#127484;",
            name_en: "Flag: Kuwait",
            name_ru: "Флаг: Кувейт",
            name_zh: "旗帜：科威特"
          },
          flag_ky: {
            code: "&#127472;&#127486;",
            name_en: "Flag: Cayman Islands",
            name_ru: "Флаг: Острова Кайман",
            name_zh: "旗帜：开曼群岛"
          },
          flag_kz: {
            code: "&#127472;&#127487;",
            name_en: "Flag: Kazakhstan",
            name_ru: "Флаг: Казахстан",
            name_zh: "旗帜：哈萨克斯坦"
          },
          flag_la: {
            code: "&#127473;&#127462;",
            name_en: "Flag: Laos",
            name_ru: "Флаг: Лаос",
            name_zh: "旗帜：老挝"
          },
          flag_lb: {
            code: "&#127473;&#127463;",
            name_en: "Flag: Lebanon",
            name_ru: "Флаг: Ливан",
            name_zh: "旗帜：黎巴嫩"
          },
          flag_lc: {
            code: "&#127473;&#127464;",
            name_en: "Flag: St. Lucia",
            name_ru: "Флаг: Сент-Люсия",
            name_zh: "旗帜：圣卢西亚"
          },
          flag_li: {
            code: "&#127473;&#127470;",
            name_en: "Flag: Liechtenstein",
            name_ru: "Флаг: Лихтенштейн",
            name_zh: "旗帜：列支敦士登"
          },
          flag_lk: {
            code: "&#127473;&#127472;",
            name_en: "Flag: Sri Lanka",
            name_ru: "Флаг: Шри-Ланка",
            name_zh: "旗帜：斯里兰卡"
          },
          flag_lr: {
            code: "&#127473;&#127479;",
            name_en: "Flag: Liberia",
            name_ru: "Флаг: Либерия",
            name_zh: "旗帜：利比里亚"
          },
          flag_ls: {
            code: "&#127473;&#127480;",
            name_en: "Flag: Lesotho",
            name_ru: "Флаг: Лесото",
            name_zh: "旗帜：莱索托"
          },
          flag_lt: {
            code: "&#127473;&#127481;",
            name_en: "Flag: Lithuania",
            name_ru: "Флаг: Литва",
            name_zh: "旗帜：立陶宛"
          },
          flag_lu: {
            code: "&#127473;&#127482;",
            name_en: "Flag: Luxembourg",
            name_ru: "Флаг: Люксембург",
            name_zh: "旗帜：卢森堡"
          },
          flag_lv: {
            code: "&#127473;&#127483;",
            name_en: "Flag: Latvia",
            name_ru: "Флаг: Латвия",
            name_zh: "旗帜：拉脱维亚"
          },
          flag_ly: {
            code: "&#127473;&#127486;",
            name_en: "Flag: Libya",
            name_ru: "Флаг: Ливия",
            name_zh: "旗帜：利比亚"
          },
          flag_ma: {
            code: "&#127474;&#127462;",
            name_en: "Flag: Morocco",
            name_ru: "Флаг: Марокко",
            name_zh: "旗帜：摩洛哥"
          },
          flag_mc: {
            code: "&#127474;&#127464;",
            name_en: "Flag: Monaco",
            name_ru: "Флаг: Монако",
            name_zh: "旗帜：摩纳哥"
          },
          flag_md: {
            code: "&#127474;&#127465;",
            name_en: "Flag: Moldova",
            name_ru: "Флаг: Молдова",
            name_zh: "旗帜：摩尔多瓦"
          },
          flag_me: {
            code: "&#127474;&#127466;",
            name_en: "Flag: Montenegro",
            name_ru: "Флаг: Черногория",
            name_zh: "旗帜：黑山"
          },
          flag_mf: {
            code: "&#127474;&#127467;",
            name_en: "Flag: St. Martin",
            name_ru: "Флаг: Сен-Мартен",
            name_zh: "旗帜：法属圣马丁"
          },
          flag_mg: {
            code: "&#127474;&#127468;",
            name_en: "Flag: Madagascar",
            name_ru: "Флаг: Мадагаскар",
            name_zh: "旗帜：马达加斯加"
          },
          flag_mh: {
            code: "&#127474;&#127469;",
            name_en: "Flag: Marshall Islands",
            name_ru: "Флаг: Маршалловы острова",
            name_zh: "旗帜：马绍尔群岛"
          },
          flag_mk: {
            code: "&#127474;&#127472;",
            name_en: "Flag: North Macedonia",
            name_ru: "Флаг: Северная Македония",
            name_zh: "旗帜：北马其顿"
          },
          flag_ml: {
            code: "&#127474;&#127473;",
            name_en: "Flag: Mali",
            name_ru: "Флаг: Мали",
            name_zh: "旗帜：马里"
          },
          flag_mm: {
            code: "&#127474;&#127474;",
            name_en: "Flag: Myanmar (Burma)",
            name_ru: "Флаг: Мьянма (Бирма)",
            name_zh: "旗帜：缅甸"
          },
          flag_mn: {
            code: "&#127474;&#127475;",
            name_en: "Flag: Mongolia",
            name_ru: "Флаг: Монголия",
            name_zh: "旗帜：蒙古"
          },
          flag_mo: {
            code: "&#127474;&#127476;",
            name_en: "Flag: Macao SAR China",
            name_ru: "Флаг: Макао (САР)",
            name_zh: "旗帜：中国澳门特别行政区"
          },
          flag_mp: {
            code: "&#127474;&#127477;",
            name_en: "Flag: Northern Mariana Islands",
            name_ru: "Флаг: Северные Марианские острова",
            name_zh: "旗帜：北马里亚纳群岛"
          },
          flag_mq: {
            code: "&#127474;&#127478;",
            name_en: "Flag: Martinique",
            name_ru: "Флаг: Мартиника",
            name_zh: "旗帜：马提尼克"
          },
          flag_mr: {
            code: "&#127474;&#127479;",
            name_en: "Flag: Mauritania",
            name_ru: "Флаг: Мавритания",
            name_zh: "旗帜：毛里塔尼亚"
          },
          flag_ms: {
            code: "&#127474;&#127480;",
            name_en: "Flag: Montserrat",
            name_ru: "Флаг: Монтсеррат",
            name_zh: "旗帜：蒙特塞拉特"
          },
          flag_mt: {
            code: "&#127474;&#127481;",
            name_en: "Flag: Malta",
            name_ru: "Флаг: Мальта",
            name_zh: "旗帜：马耳他"
          },
          flag_mu: {
            code: "&#127474;&#127482;",
            name_en: "Flag: Mauritius",
            name_ru: "Флаг: Маврикий",
            name_zh: "旗帜：毛里求斯"
          },
          flag_mv: {
            code: "&#127474;&#127483;",
            name_en: "Flag: Maldives",
            name_ru: "Флаг: Мальдивы",
            name_zh: "旗帜：马尔代夫"
          },
          flag_mw: {
            code: "&#127474;&#127484;",
            name_en: "Flag: Malawi",
            name_ru: "Флаг: Малави",
            name_zh: "旗帜：马拉维"
          },
          flag_mx: {
            code: "&#127474;&#127485;",
            name_en: "Flag: Mexico",
            name_ru: "Флаг: Мексика",
            name_zh: "旗帜：墨西哥"
          },
          flag_my: {
            code: "&#127474;&#127486;",
            name_en: "Flag: Malaysia",
            name_ru: "Флаг: Малайзия",
            name_zh: "旗帜：马来西亚"
          },
          flag_mz: {
            code: "&#127474;&#127487;",
            name_en: "Flag: Mozambique",
            name_ru: "Флаг: Мозамбик",
            name_zh: "旗帜：莫桑比克"
          },
          flag_na: {
            code: "&#127475;&#127462;",
            name_en: "Flag: Namibia",
            name_ru: "Флаг: Намибия",
            name_zh: "旗帜：纳米比亚"
          },
          flag_nc: {
            code: "&#127475;&#127464;",
            name_en: "Flag: New Caledonia",
            name_ru: "Флаг: Новая Каледония",
            name_zh: "旗帜：新喀里多尼亚"
          },
          flag_ne: {
            code: "&#127475;&#127466;",
            name_en: "Flag: Niger",
            name_ru: "Флаг: Нигер",
            name_zh: "旗帜：尼日尔"
          },
          flag_nf: {
            code: "&#127475;&#127467;",
            name_en: "Flag: Norfolk Island",
            name_ru: "Флаг: Остров Норфолк",
            name_zh: "旗帜：诺福克岛"
          },
          flag_ng: {
            code: "&#127475;&#127468;",
            name_en: "Flag: Nigeria",
            name_ru: "Флаг: Нигерия",
            name_zh: "旗帜：尼日利亚"
          },
          flag_ni: {
            code: "&#127475;&#127470;",
            name_en: "Flag: Nicaragua",
            name_ru: "Флаг: Никарагуа",
            name_zh: "旗帜：尼加拉瓜"
          },
          flag_nl: {
            code: "&#127475;&#127473;",
            name_en: "Flag: Netherlands",
            name_ru: "Флаг: Нидерланды",
            name_zh: "旗帜：荷兰"
          },
          flag_no: {
            code: "&#127475;&#127476;",
            name_en: "Flag: Norway",
            name_ru: "Флаг: Норвегия",
            name_zh: "旗帜：挪威"
          },
          flag_np: {
            code: "&#127475;&#127477;",
            name_en: "Flag: Nepal",
            name_ru: "Флаг: Непал",
            name_zh: "旗帜：尼泊尔"
          },
          flag_nr: {
            code: "&#127475;&#127479;",
            name_en: "Flag: Nauru",
            name_ru: "Флаг: Науру",
            name_zh: "旗帜：瑙鲁"
          },
          flag_nu: {
            code: "&#127475;&#127482;",
            name_en: "Flag: Niue",
            name_ru: "Флаг: Ниуэ",
            name_zh: "旗帜：纽埃"
          },
          flag_nz: {
            code: "&#127475;&#127487;",
            name_en: "Flag: New Zealand",
            name_ru: "Флаг: Новая Зеландия",
            name_zh: "旗帜：新西兰"
          },
          flag_om: {
            code: "&#127476;&#127474;",
            name_en: "Flag: Oman",
            name_ru: "Флаг: Оман",
            name_zh: "旗帜：阿曼"
          },
          flag_pa: {
            code: "&#127477;&#127462;",
            name_en: "Flag: Panama",
            name_ru: "Флаг: Панама",
            name_zh: "旗帜：巴拿马"
          },
          flag_pe: {
            code: "&#127477;&#127466;",
            name_en: "Flag: Peru",
            name_ru: "Флаг: Перу",
            name_zh: "旗帜：秘鲁"
          },
          flag_pf: {
            code: "&#127477;&#127467;",
            name_en: "Flag: French Polynesia",
            name_ru: "Флаг: Французская Полинезия",
            name_zh: "旗帜：法属波利尼西亚"
          },
          flag_pg: {
            code: "&#127477;&#127468;",
            name_en: "Flag: Papua New Guinea",
            name_ru: "Флаг: Папуа — Новая Гвинея",
            name_zh: "旗帜：巴布亚新几内亚"
          },
          flag_ph: {
            code: "&#127477;&#127469;",
            name_en: "Flag: Philippines",
            name_ru: "Флаг: Филиппины",
            name_zh: "旗帜：菲律宾"
          },
          flag_pk: {
            code: "&#127477;&#127472;",
            name_en: "Flag: Pakistan",
            name_ru: "Флаг: Пакистан",
            name_zh: "旗帜：巴基斯坦"
          },
          flag_pl: {
            code: "&#127477;&#127473;",
            name_en: "Flag: Poland",
            name_ru: "Флаг: Польша",
            name_zh: "旗帜：波兰"
          },
          flag_pm: {
            code: "&#127477;&#127474;",
            name_en: "Flag: St. Pierre & Miquelon",
            name_ru: "Флаг: Сен-Пьер и Микелон",
            name_zh: "旗帜：圣皮埃尔和密克隆群岛"
          },
          flag_pn: {
            code: "&#127477;&#127475;",
            name_en: "Flag: Pitcairn Islands",
            name_ru: "Флаг: Острова Питкэрн",
            name_zh: "旗帜：皮特凯恩群岛"
          },
          flag_pr: {
            code: "&#127477;&#127479;",
            name_en: "Flag: Puerto Rico",
            name_ru: "Флаг: Пуэрто-Рико",
            name_zh: "旗帜：波多黎各"
          },
          flag_ps: {
            code: "&#127477;&#127480;",
            name_en: "Flag: Palestine",
            name_ru: "Флаг: Палестина",
            name_zh: "旗帜：巴勒斯坦领土"
          },
          flag_pt: {
            code: "&#127477;&#127481;",
            name_en: "Flag: Portugal",
            name_ru: "Флаг: Португалия",
            name_zh: "旗帜：葡萄牙"
          },
          flag_pw: {
            code: "&#127477;&#127484;",
            name_en: "Flag: Palau",
            name_ru: "Флаг: Палау",
            name_zh: "旗帜：帕劳"
          },
          flag_py: {
            code: "&#127477;&#127486;",
            name_en: "Flag: Paraguay",
            name_ru: "Флаг: Парагвай",
            name_zh: "旗帜：巴拉圭"
          },
          flag_qa: {
            code: "&#127478;&#127462;",
            name_en: "Flag: Qatar",
            name_ru: "Флаг: Катар",
            name_zh: "旗帜：卡塔尔"
          },
          flag_re: {
            code: "&#127479;&#127466;",
            name_en: "Flag: Réunion",
            name_ru: "Флаг: Реюньон",
            name_zh: "旗帜：留尼汪"
          },
          flag_ro: {
            code: "&#127479;&#127476;",
            name_en: "Flag: Romania",
            name_ru: "Флаг: Румыния",
            name_zh: "旗帜：罗马尼亚"
          },
          flag_rs: {
            code: "&#127479;&#127480;",
            name_en: "Flag: Serbia",
            name_ru: "Флаг: Сербия",
            name_zh: "旗帜：塞尔维亚"
          },
          flag_ru: {
            code: "&#127479;&#127482;",
            name_en: "Flag: Russia",
            name_ru: "Флаг: Россия",
            name_zh: "旗帜：俄罗斯"
          },
          flag_rw: {
            code: "&#127479;&#127484;",
            name_en: "Flag: Rwanda",
            name_ru: "Флаг: Руанда",
            name_zh: "旗帜：卢旺达"
          },
          flag_sa: {
            code: "&#127480;&#127462;",
            name_en: "Flag: Saudi Arabia",
            name_ru: "Флаг: Саудовская Аравия",
            name_zh: "旗帜：沙特阿拉伯"
          },
          flag_sb: {
            code: "&#127480;&#127463;",
            name_en: "Flag: Solomon Islands",
            name_ru: "Флаг: Соломоновы Острова",
            name_zh: "旗帜：所罗门群岛"
          },
          flag_sc: {
            code: "&#127480;&#127464;",
            name_en: "Flag: Seychelles",
            name_ru: "Флаг: Сейшелы",
            name_zh: "旗帜：塞舌尔"
          },
          flag_sd: {
            code: "&#127480;&#127465;",
            name_en: "Flag: Sudan",
            name_ru: "Флаг: Судан",
            name_zh: "旗帜：苏丹"
          },
          flag_se: {
            code: "&#127480;&#127466;",
            name_en: "Flag: Sweden",
            name_ru: "Флаг: Швеция",
            name_zh: "旗帜：瑞典"
          },
          flag_sg: {
            code: "&#127480;&#127468;",
            name_en: "Flag: Singapore",
            name_ru: "Флаг: Сингапур",
            name_zh: "旗帜：新加坡"
          },
          flag_sh: {
            code: "&#127480;&#127469;",
            name_en: "Flag: St. Helena",
            name_ru: "Флаг: Остров Святой Елены",
            name_zh: "旗帜：圣赫勒拿"
          },
          flag_si: {
            code: "&#127480;&#127470;",
            name_en: "Flag: Slovenia",
            name_ru: "Флаг: Словения",
            name_zh: "旗帜：斯洛文尼亚"
          },
          flag_sj: {
            code: "&#127480;&#127471;",
            name_en: "Flag: Svalbard & Jan Mayen",
            name_ru: "Флаг: Шпицберген и Ян-Майен",
            name_zh: "旗帜：斯瓦尔巴和扬马延"
          },
          flag_sk: {
            code: "&#127480;&#127472;",
            name_en: "Flag: Slovakia",
            name_ru: "Флаг: Словакия",
            name_zh: "旗帜：斯洛伐克"
          },
          flag_sl: {
            code: "&#127480;&#127473;",
            name_en: "Flag: Sierra Leone",
            name_ru: "Флаг: Сьерра-Леоне",
            name_zh: "旗帜：塞拉利昂"
          },
          flag_sm: {
            code: "&#127480;&#127474;",
            name_en: "Flag: San Marino",
            name_ru: "Флаг: Сан-Марино",
            name_zh: "旗帜：圣马力诺"
          },
          flag_sn: {
            code: "&#127480;&#127475;",
            name_en: "Flag: Senegal",
            name_ru: "Флаг: Сенегал",
            name_zh: "旗帜：塞内加尔"
          },
          flag_so: {
            code: "&#127480;&#127476;",
            name_en: "Flag: Somalia",
            name_ru: "Флаг: Сомали",
            name_zh: "旗帜：索马里"
          },
          flag_sr: {
            code: "&#127480;&#127479;",
            name_en: "Flag: Suriname",
            name_ru: "Флаг: Суринам",
            name_zh: "旗帜：苏里南"
          },
          flag_ss: {
            code: "&#127480;&#127480;",
            name_en: "Flag: South Sudan",
            name_ru: "Флаг: Южный Судан",
            name_zh: "旗帜：南苏丹"
          },
          flag_st: {
            code: "&#127480;&#127481;",
            name_en: "Flag: São Tomé & Príncipe",
            name_ru: "Флаг: Сан-Томе и Принсипи",
            name_zh: "旗帜：圣多美和普林西比"
          },
          flag_sv: {
            code: "&#127480;&#127483;",
            name_en: "Flag: El Salvador",
            name_ru: "Флаг: Сальвадор",
            name_zh: "旗帜：萨尔瓦多"
          },
          flag_sx: {
            code: "&#127480;&#127485;",
            name_en: "Flag: Sint Maarten",
            name_ru: "Флаг: Синт-Мартен",
            name_zh: "旗帜：荷属圣马丁"
          },
          flag_sy: {
            code: "&#127480;&#127486;",
            name_en: "Flag: Syria",
            name_ru: "Флаг: Сирия",
            name_zh: "旗帜：叙利亚"
          },
          flag_sz: {
            code: "&#127480;&#127487;",
            name_en: "Flag: Eswatini",
            name_ru: "Флаг: Эсватини",
            name_zh: "旗帜：斯威士兰"
          },
          flag_ta: {
            code: "&#127481;&#127462;",
            name_en: "Flag: Tristan da Cunha",
            name_ru: "Флаг: Тристан-да-Кунья",
            name_zh: "旗帜：特里斯坦-达库尼亚群岛"
          },
          flag_tc: {
            code: "&#127481;&#127464;",
            name_en: "Flag: Turks & Caicos Islands",
            name_ru: "Флаг: Теркс и Кайкос",
            name_zh: "旗帜：特克斯和凯科斯群岛"
          },
          flag_td: {
            code: "&#127481;&#127465;",
            name_en: "Flag: Chad",
            name_ru: "Флаг: Чад",
            name_zh: "旗帜：乍得"
          },
          flag_tf: {
            code: "&#127481;&#127467;",
            name_en: "Flag: French Southern Territories",
            name_ru: "Флаг: Французские Южные Территории",
            name_zh: "旗帜：法属南部领地"
          },
          flag_tg: {
            code: "&#127481;&#127468;",
            name_en: "Flag: Togo",
            name_ru: "Флаг: Того",
            name_zh: "旗帜：多哥"
          },
          flag_th: {
            code: "&#127481;&#127469;",
            name_en: "Flag: Thailand",
            name_ru: "Флаг: Таиланд",
            name_zh: "旗帜：泰国"
          },
          flag_tj: {
            code: "&#127481;&#127471;",
            name_en: "Flag: Tajikistan",
            name_ru: "Флаг: Таджикистан",
            name_zh: "旗帜：塔吉克斯坦"
          },
          flag_tk: {
            code: "&#127481;&#127472;",
            name_en: "Flag: Tokelau",
            name_ru: "Флаг: Токелау",
            name_zh: "旗帜：托克劳"
          },
          flag_tl: {
            code: "&#127481;&#127473;",
            name_en: "Flag: Timor-Leste",
            name_ru: "Флаг: Восточный Тимор",
            name_zh: "旗帜：东帝汶"
          },
          flag_tm: {
            code: "&#127481;&#127474;",
            name_en: "Flag: Turkmenistan",
            name_ru: "Флаг: Туркменистан",
            name_zh: "旗帜：土库曼斯坦"
          },
          flag_tn: {
            code: "&#127481;&#127475;",
            name_en: "Flag: Tunisia",
            name_ru: "Флаг: Тунис",
            name_zh: "旗帜：突尼斯"
          },
          flag_to: {
            code: "&#127481;&#127476;",
            name_en: "Flag: Tonga",
            name_ru: "Флаг: Тонга",
            name_zh: "旗帜：汤加"
          },
          flag_tr: {
            code: "&#127481;&#127479;",
            name_en: "Flag: Turkey",
            name_ru: "Флаг: Турция",
            name_zh: "旗帜：土耳其"
          },
          flag_tt: {
            code: "&#127481;&#127481;",
            name_en: "Flag: Trinidad & Tobago",
            name_ru: "Флаг: Тринидад и Тобаго",
            name_zh: "旗帜：特立尼达和多巴哥"
          },
          flag_tv: {
            code: "&#127481;&#127483;",
            name_en: "Flag: Tuvalu",
            name_ru: "Флаг: Тувалу",
            name_zh: "旗帜：图瓦卢"
          },
          flag_tw: {
            code: "&#127481;&#127484;",
            name_en: "Flag: Taiwan",
            name_ru: "Флаг: Тайвань",
            name_zh: "旗帜：台湾"
          },
          flag_tz: {
            code: "&#127481;&#127487;",
            name_en: "Flag: Tanzania",
            name_ru: "Флаг: Танзания",
            name_zh: "旗帜：坦桑尼亚"
          },
          flag_ua: {
            code: "&#127482;&#127462;",
            name_en: "Flag: Ukraine",
            name_ru: "Флаг: Украина",
            name_zh: "旗帜：乌克兰"
          },
          flag_ug: {
            code: "&#127482;&#127468;",
            name_en: "Flag: Uganda",
            name_ru: "Флаг: Уганда",
            name_zh: "旗帜：乌干达"
          },
          flag_um: {
            code: "&#127482;&#127474;",
            name_en: "Flag: U.S. Outlying Islands",
            name_ru: "Флаг: Внешние малые о-ва США",
            name_zh: "旗帜：美国本土外小岛屿"
          },
          flag_un: {
            code: "&#127482;&#127475;",
            name_en: "Flag: United Nations",
            name_ru: "Флаг: ООН",
            name_zh: "旗帜：联合国"
          },
          flag_us: {
            code: "&#127482;&#127480;",
            name_en: "Flag: United States",
            name_ru: "Флаг: США",
            name_zh: "旗帜：美国"
          },
          flag_uy: {
            code: "&#127482;&#127486;",
            name_en: "Flag: Uruguay",
            name_ru: "Флаг: Уругвай",
            name_zh: "旗帜：乌拉圭"
          },
          flag_uz: {
            code: "&#127482;&#127487;",
            name_en: "Flag: Uzbekistan",
            name_ru: "Флаг: Узбекистан",
            name_zh: "旗帜：乌兹别克斯坦"
          },
          flag_va: {
            code: "&#127483;&#127462;",
            name_en: "Flag: Vatican City",
            name_ru: "Флаг: Ватикан",
            name_zh: "旗帜：梵蒂冈"
          },
          flag_vc: {
            code: "&#127483;&#127464;",
            name_en: "Flag: St. Vincent & Grenadines",
            name_ru: "Флаг: Сент-Винсент и Гренадины",
            name_zh: "旗帜：圣文森特和格林纳丁斯"
          },
          flag_ve: {
            code: "&#127483;&#127466;",
            name_en: "Flag: Venezuela",
            name_ru: "Флаг: Венесуэла",
            name_zh: "旗帜：委内瑞拉"
          },
          flag_vg: {
            code: "&#127483;&#127468;",
            name_en: "Flag: British Virgin Islands",
            name_ru: "Флаг: Британские Виргинские о-ва",
            name_zh: "旗帜：英属维尔京群岛"
          },
          flag_vi: {
            code: "&#127483;&#127470;",
            name_en: "Flag: U.S. Virgin Islands",
            name_ru: "Флаг: Американские Виргинские о-ва",
            name_zh: "旗帜：美属维尔京群岛"
          },
          flag_vn: {
            code: "&#127483;&#127475;",
            name_en: "Flag: Vietnam",
            name_ru: "Флаг: Вьетнам",
            name_zh: "旗帜：越南"
          },
          flag_vu: {
            code: "&#127483;&#127482;",
            name_en: "Flag: Vanuatu",
            name_ru: "Флаг: Вануату",
            name_zh: "旗帜：瓦努阿图"
          },
          flag_wf: {
            code: "&#127484;&#127467;",
            name_en: "Flag: Wallis & Futuna",
            name_ru: "Флаг: Уоллис и Футуна",
            name_zh: "旗帜：瓦利斯和富图纳"
          },
          flag_ws: {
            code: "&#127484;&#127480;",
            name_en: "Flag: Samoa",
            name_ru: "Флаг: Самоа",
            name_zh: "旗帜：萨摩亚"
          },
          flag_xk: {
            code: "&#127485;&#127472;",
            name_en: "Flag: Kosovo",
            name_ru: "Флаг: Косово",
            name_zh: "旗帜：科索沃"
          },
          flag_ye: {
            code: "&#127486;&#127466;",
            name_en: "Flag: Yemen",
            name_ru: "Флаг: Йемен",
            name_zh: "旗帜：也门"
          },
          flag_yt: {
            code: "&#127486;&#127481;",
            name_en: "Flag: Mayotte",
            name_ru: "Флаг: Майотта",
            name_zh: "旗帜：马约特"
          },
          flag_za: {
            code: "&#127487;&#127462;",
            name_en: "Flag: South Africa",
            name_ru: "Флаг: ЮАР",
            name_zh: "旗帜：南非"
          },
          flag_zm: {
            code: "&#127487;&#127474;",
            name_en: "Flag: Zambia",
            name_ru: "Флаг: Замбия",
            name_zh: "旗帜：赞比亚"
          },
          flag_zw: {
            code: "&#127487;&#127484;",
            name_en: "Flag: Zimbabwe",
            name_ru: "Флаг: Зимбабве",
            name_zh: "旗帜：津巴布韦"
          },
        
          // Дополнительные региональные флаги (England, Scotland, Wales)
          england_flag: {
            code: "&#127988;&#917607;&#917602;&#917605;&#917614;&#917607;&#917631;",
            name_en: "Flag: England",
            name_ru: "Флаг: Англия",
            name_zh: "旗帜：英格兰"
          },
          scotland_flag: {
            code: "&#127988;&#917607;&#917602;&#917619;&#917603;&#917620;&#917631;",
            name_en: "Flag: Scotland",
            name_ru: "Флаг: Шотландия",
            name_zh: "旗帜：苏格兰"
          },
          wales_flag: {
            code: "&#127988;&#917607;&#917602;&#917623;&#917612;&#917619;&#917631;",
            name_en: "Flag: Wales",
            name_ru: "Флаг: Уэльс",
            name_zh: "旗帜：威尔士"
          }
        }
      }
    };
    this.emojiGroupsSel=[];
    this.emojiGroupsSelObj={};
    for (const key in this.emojiGroups) {
      //название группы - ключ messages.js emoji.group.<ключ группы>
      this.emojiGroups[key].name=tx(`emoji.group.${key}`);
      this.emojiGroupsSelObj[key]=this.emojiGroups[key].name;
      this.emojiGroupsSel.push(
        {value:key,label:this.emojiGroups[key].name,selected:true}
      )
      for (const key2 in this.emojiGroups[key].values) {
        //строка поиска: названия на всех языках в нижнем регистре
        this.emojiGroups[key].values[key2].search_lc=emojiNameLangs.map(l=>this.emojiGroups[key].values[key2][`name_${l}`] || '').join('\n').toLowerCase();
        let strM=this.emojiGroups[key].values[key2].code.split(';');
        strM.pop();
        strM=strM.map(el=>parseInt(el.substring(2),10));
        this.emojiGroups[key].values[key2].str=String.fromCodePoint(...strM);
      }   
    }
    this.state = {
      activeGroupIndex: 0,
      modalShow:false,
      searchTerm: "",
      searchGroup:this.emojiGroupsSelObj,
      last:[
        ['smileys','blush'],
        ['smileys','wink'],
        ['smileys','kissing_heart'],
        ['smileys','hugs'],
        ['smileys','pensive'],
        ['smileys','thinking'],
        ['smileys','rofl'],
        ['smileys','cry'],
        ['smileys','astonished'],
        ['smileys','angry'],        
        ['emotions','heart'],
        ['people','wave'],
        ['people','ok_hand'],
        ['people','thumbs_up'],
        ['people','thumbs_down'],
        ['people','handshake']
      ]
    };
    this.typingTimeout = null;
    //this.refSelectGroup = React.createRef(); 
  }

  handleShow(emojiChangeIn) {
    this.setState({modalShow:true,emojiChange:emojiChangeIn});
  }

  handleHide() {
    this.setState({modalShow:false,emojiChange:undefined});
  }

  componentWillUnmount() {
    clearTimeout(this.typingTimeout);
  }

  handleSearchChange = (event,thisV) => {
    const value = event.target.value;
    // Сбрасываем предыдущий таймер,
    // если пользователь продолжает ввод
    clearTimeout(this.typingTimeout);
    // Устанавливаем новый таймер на 500 мс
    this.typingTimeout = setTimeout(() => {
      thisV.setState({value});
      this.setState({ searchTerm: value });
    }, 500);
  };
  
  render() {
    let isFilter=false,searchTermLower;
    const isFilterGroup=(Object.keys(this.state.searchGroup).length!==this.emojiGroupsSel.length);
    if (typeof this.state.searchTerm==='string') {
      searchTermLower=this.state.searchTerm.trim().toLowerCase();
      if (searchTermLower.length>0) {
        isFilter=true;  
      }
    }
    const emojiChange=(params)=>{
      this.state.emojiChange(params,this);
    }

    const setFirstForLast=(lastExist,keyGroup,keyVal,index)=>{
      var newLast=[...this.state.last];
      if (lastExist) {
        const [movedItem] = newLast.splice(index, 1);
        // Вставляем элемент в новую позицию
        newLast.splice(0, 0, movedItem);
      }
      else {
        newLast.pop();
        newLast.unshift([keyGroup,keyVal])  
      }
      this.setState({
        modalShow:false,
        last:newLast
      })
    }
    const Last=()=>{
      return <div className="emoji-picker__groups last10">
                <div>{tx('emoji.recent')}</div>
                {this.state.last.map((el,index)=>{
                  return <a 
                    className="oneEmoji"
                    title={emojiName(this.emojiGroups[el[0]].values[el[1]])}
                    onClick={()=>{
                      emojiChange({cat:el[0],name:el[1],val:this.emojiGroups[el[0]].values[el[1]].str});
                      if (index>0) {
                        setFirstForLast(true,el[0],el[1],index);
                      }
                      else {
                        this.handleHide();
                      }
                    }}
                  >
                    {this.emojiGroups[el[0]].values[el[1]].str}
                  </a>
                })}
             </div>;  
    };
    const ViewEmoji=()=>{
      var res=[];
      for (const key in this.emojiGroups) {
        const ViewGroup=()=>{
          const resG=[];
          for (const keyG in this.emojiGroups[key].values) {
            let isAdd=false;
            if (isFilter) {
              //поиск по названиям на всех языках (при любом языке интерфейса)
              if (this.emojiGroups[key].values[keyG].search_lc.includes(searchTermLower)) {
                isAdd=true;  
              }
            }
            else {
              isAdd=true; 
            }
            if (isAdd) {
              resG.push(
                <a 
                  className="oneEmoji"
                  title={emojiName(this.emojiGroups[key].values[keyG])}
                  onClick={()=>{
                    emojiChange({cat:key,name:keyG,val:this.emojiGroups[key].values[keyG].str});
                    //ищем в недавних, если нет добавляем в начало удаляем последний, если есть перемещаем в начало
                    var lastExist=false;
                    for (var index = 0; index < this.state.last.length; index++) {
                      var el = this.state.last[index];
                      if ((el[0]===key) && (el[1]===keyG)) {
                        lastExist=true;
                        break;
                      }
                    } 
                    if (((lastExist) && (index>0)) || (!lastExist)) {                   
                      setFirstForLast(lastExist,key,keyG,index);  
                    }
                    else {
                      this.handleHide()
                    }
                  }}
                >
                  {this.emojiGroups[key].values[keyG].str}
                </a>
              );
            }
          }  
          return resG;  
        }
        if ((!isFilterGroup) || (this.state.searchGroup.hasOwnProperty(key))) {
          const resVG=ViewGroup();
          if (resVG.length>0) {
            res.push(
              <div className="emoji-picker__groups">
                <div>{this.emojiGroups[key].name}</div>
                {resVG}
              </div>
            );
          }
        }
      }
      if (res.length>0) {
        return res;
      }
      else {
        return <div className="emojiNullFltr">{tx('sm.nothing')}</div>
      }
    }
    return (
      <div className="emoji-picker">
        <Modal 
          {...modalExitProps}
          size="xl" 
          show={this.state.modalShow}
          onHide={() =>{
            if (!!this.state.handleButtonCancel) {
              this.state.handleButtonCancel(this)
            }
            else {
              this.handleHide();
            }
          }}
          aria-labelledby="contained-modal-title-vcenter">
            <Modal.Header closeButton style={{flexWrap: 'wrap'}}>
              <Modal.Title id="contained-modal-title-vcenter">
                {tx('emoji.title')}
              </Modal.Title>
              <style>
                {`div#catEmoji {
                  margin: 0 0 0 0.3rem;
                  span.multiselect-native-select div.btn-group button.multiselect.dropdown-toggle.btn.btn-default {
                    width: 13rem;
                    min-height: 1.5rem;
                  }
                }`}
              </style>
              <MultiselectBoot
                obj={{
                  divID:'catEmoji',
                  label:tx('emoji.categories'),
                  multiple:true,
                  options:this.emojiGroupsSel,
                  handleDropdownHidden:(thisV)=>{
                    const searchGroupNew={};
                    for (const el of thisV.state.checkedOptions) {
                      searchGroupNew[el]=true;  
                    }
                    this.setState({searchGroup:searchGroupNew});
                  }    
                }}
              />
              <BootstrapInput
                obj={{
                  label:tx('emoji.desc'),
                  id:"emojiDescFltr",
                  placeholder:tx('emoji.searchDesc'),
                  onChange:(event,thisV)=>this.handleSearchChange(event,thisV),
                  bootstrapInputContainerStyle:{margin:'0 0 0 0.3rem'},
                  style:{width:'13rem',height:'calc(1.5em + .75rem + 2px)'}
                }}
              />
            </Modal.Header>
            <Modal.Body className="show-grid" style={(!!this.state.bodyStyle)?this.state.bodyStyle:{paddingLeft:'3em'}}>
              <Last/>
              <ViewEmoji/>
            </Modal.Body>
          </Modal>                
      </div>
    );
  }
}

export default EmojiPicker;