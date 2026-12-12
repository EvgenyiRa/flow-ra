'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

const emojiGroups = {
  smileys:{
    name_en: "Smileys", 
    name_ru: "Смайлики",
    values:{  
      grinning: {
        code: "&#128512;", 
        name_en: "Grinning Face", 
        name_ru: "Улыбающееся лицо"
      },
      smiley: {
        code: "&#128515;", 
        name_en: "Smiling Face with Open Mouth", 
        name_ru: "Улыбающееся лицо с открытым ртом"
      },
      smile: {
        code: "&#128516;", 
        name_en: "Smiling Face with Open Mouth and Smiling Eyes", 
        name_ru: "Улыбающееся лицо с прищуренными глазами"
      },
      grin: {
        code: "&#128513;", 
        name_en: "Beaming Face with Smiling Eyes", 
        name_ru: "Широкая улыбка с прищуренными глазами"
      },
      laughing: {
        code: "&#128518;", 
        name_en: "Grinning Squinting Face", 
        name_ru: "Хохочущее лицо с зажмуренными глазами"
      },
      sweat_smile: {
        code: "&#128517;", 
        name_en: "Grinning Face with Sweat", 
        name_ru: "Улыбающееся лицо с капелькой пота"
      },
      rofl: {
        code: "&#129315;", 
        name_en: "Rolling on the Floor Laughing", 
        name_ru: "Кататься по полу от смеха"
      },
      joy: {
        code: "&#128514;", 
        name_en: "Face with Tears of Joy", 
        name_ru: "Лицо со слезами радости"
      },
      slightly_smiling_face: {
        code: "&#128578;",
        name_en: "Slightly Smiling Face",
        name_ru: "Слегка улыбающееся лицо"
      },
      upside_down_face: {
        code: "&#128579;",
        name_en: "Upside-Down Face",
        name_ru: "Перевёрнутое лицо"
      },
      wink: {
        code: "&#128521;",
        name_en: "Winking Face",
        name_ru: "Подмигивающее лицо"
      },
      blush: {
        code: "&#128522;",
        name_en: "Smiling Face with Smiling Eyes",
        name_ru: "Улыбающееся лицо с добрыми глазами"
      },
      innocent: {
        code: "&#128519;",
        name_en: "Smiling Face with Halo",
        name_ru: "Улыбающееся лицо с нимбом"
      },
      smiling_face_with_3_hearts: {
        code: "&#129392;",
        name_en: "Smiling Face with Hearts",
        name_ru: "Улыбающееся лицо с сердечками"
      },
      heart_eyes: {
        code: "&#128525;",
        name_en: "Smiling Face with Heart-Eyes",
        name_ru: "Влюблённое лицо"
      },
      star_struck: {
        code: "&#129321;",
        name_en: "Star-Struck",
        name_ru: "Лицо с сияющими звёздами в глазах"
      },
      kissing_heart: {
        code: "&#128536;",
        name_en: "Face Blowing a Kiss",
        name_ru: "Отправляющее поцелуй лицо"
      },
      kissing: {
        code: "&#128535;",
        name_en: "Kissing Face",
        name_ru: "Целующее лицо"
      },
      relaxed: {
        code: "&#9786;",
        name_en: "Smiling Face (legacy)",
        name_ru: "Улыбающееся лицо (классическое)"
      },
      kissing_closed_eyes: {
        code: "&#128538;",
        name_en: "Kissing Face with Closed Eyes",
        name_ru: "Целующее лицо с закрытыми глазами"
      },
      kissing_smiling_eyes: {
        code: "&#128537;",
        name_en: "Kissing Face with Smiling Eyes",
        name_ru: "Целующее лицо с прищуренными глазами"
      },
      yum: {
        code: "&#128523;",
        name_en: "Face Savoring Food",
        name_ru: "Лицо, смакующее еду"
      },
      stuck_out_tongue: {
        code: "&#128539;",
        name_en: "Face with Tongue",
        name_ru: "Лицо с высунутым языком"
      },
      stuck_out_tongue_winking_eye: {
        code: "&#128540;",
        name_en: "Winking Face with Tongue",
        name_ru: "Подмигивающее лицо с высунутым языком"
      },
      zany_face: {
        code: "&#129322;",
        name_en: "Zany Face",
        name_ru: "Чокнутое лицо"
      },
      stuck_out_tongue_closed_eyes: {
        code: "&#128541;",
        name_en: "Squinting Face with Tongue",
        name_ru: "Лицо с высунутым языком и зажмуренными глазами"
      },
      money_mouth_face: {
        code: "&#129297;",
        name_en: "Money-Mouth Face",
        name_ru: "Лицо с деньгами во рту"
      },
      hugs: {
        code: "&#129303;",
        name_en: "Hugging Face",
        name_ru: "Обнимающее лицо"
      },
      hand_over_mouth: {
        code: "&#129325;",
        name_en: "Face with Hand Over Mouth",
        name_ru: "Лицо с рукой у рта (ух ты!)"
      },
      shushing_face: {
        code: "&#129323;",
        name_en: "Shushing Face",
        name_ru: "Тсс! Лицо, призывающее к тишине"
      },
      thinking: {
        code: "&#129300;",
        name_en: "Thinking Face",
        name_ru: "Задумчивое лицо"
      },
      zipper_mouth_face: {
        code: "&#129296;",
        name_en: "Zipper-Mouth Face",
        name_ru: "Лицо с молнией вместо рта"
      },
      raised_eyebrow: {
        code: "&#129320;",
        name_en: "Face with Raised Eyebrow",
        name_ru: "Лицо с приподнятой бровью"
      },
      neutral_face: {
        code: "&#128528;",
        name_en: "Neutral Face",
        name_ru: "Нейтральное лицо"
      },
      expressionless: {
        code: "&#128529;",
        name_en: "Expressionless Face",
        name_ru: "Лицо без эмоций"
      },
      no_mouth: {
        code: "&#128566;",
        name_en: "Face Without Mouth",
        name_ru: "Лицо без рта"
      },
      smirk: {
        code: "&#128527;",
        name_en: "Smirking Face",
        name_ru: "Ухмыляющееся лицо"
      },
      unamused: {
        code: "&#128530;",
        name_en: "Unamused Face",
        name_ru: "Недовольное лицо"
      },
      roll_eyes: {
        code: "&#128580;",
        name_en: "Face with Rolling Eyes",
        name_ru: "Закатывающее глаза лицо"
      },
      grimacing: {
        code: "&#128556;",
        name_en: "Grimacing Face",
        name_ru: "Лицо с оскалом (гримасой)"
      },
      lying_face: {
        code: "&#129317;",
        name_en: "Lying Face",
        name_ru: "Лицо-лжец (с длинным носом)"
      },
      relieved: {
        code: "&#128524;",
        name_en: "Relieved Face",
        name_ru: "Облегчённое лицо"
      },
      pensive: {
        code: "&#128532;",
        name_en: "Pensive Face",
        name_ru: "Задумчивое/печальное лицо"
      },
      sleepy: {
        code: "&#128554;",
        name_en: "Sleepy Face",
        name_ru: "Сонное лицо"
      },
      drooling_face: {
        code: "&#129316;",
        name_en: "Drooling Face",
        name_ru: "Лицо, пускающее слюни"
      },
      sleeping: {
        code: "&#128564;",
        name_en: "Sleeping Face",
        name_ru: "Спящее лицо"
      },
      mask: {
        code: "&#128567;",
        name_en: "Face with Medical Mask",
        name_ru: "Лицо в медицинской маске"
      },
      face_with_thermometer: {
        code: "&#129298;",
        name_en: "Face with Thermometer",
        name_ru: "Лицо с термометром"
      },
      face_with_head_bandage: {
        code: "&#129301;",
        name_en: "Face with Head-Bandage",
        name_ru: "Лицо с перевязанной головой"
      },
      nauseated_face: {
        code: "&#129314;",
        name_en: "Nauseated Face",
        name_ru: "Тошнотворное лицо"
      },
      vomiting_face: {
        code: "&#129326;",
        name_en: "Face Vomiting",
        name_ru: "Лицо, которое тошнит"
      },
      sneezing_face: {
        code: "&#129319;",
        name_en: "Sneezing Face",
        name_ru: "Чихающее лицо"
      },
      hot_face: {
        code: "&#129397;",
        name_en: "Hot Face",
        name_ru: "Раскалённое (жаркое) лицо"
      },
      cold_face: {
        code: "&#129398;",
        name_en: "Cold Face",
        name_ru: "Продрогшее (замёрзшее) лицо"
      },
      woozy_face: {
        code: "&#129396;",
        name_en: "Woozy Face",
        name_ru: "Ошалевшее лицо (голова кружится)"
      },
      dizzy_face: {
        code: "&#128565;",
        name_en: "Dizzy Face",
        name_ru: "Закружившееся лицо"
      },
      exploding_head: {
        code: "&#129327;",
        name_en: "Exploding Head",
        name_ru: "Взорвавшийся мозг (шок)"
      },
      cowboy_face: {
        code: "&#129312;",
        name_en: "Cowboy Hat Face",
        name_ru: "Лицо в ковбойской шляпе"
      },
      partying_face: {
        code: "&#129395;",
        name_en: "Partying Face",
        name_ru: "Веселящееся лицо (с колпаком)"
      },
      sunglasses: {
        code: "&#128526;",
        name_en: "Smiling Face with Sunglasses",
        name_ru: "Лицо в солнцезащитных очках"
      },
      nerd_face: {
        code: "&#129299;",
        name_en: "Nerd Face",
        name_ru: "Лицо ботаника (в очках)"
      },
      monocle_face: {
        code: "&#129488;",
        name_en: "Face with Monocle",
        name_ru: "Лицо с моноклем"
      },
      confused: {
        code: "&#128533;",
        name_en: "Confused Face",
        name_ru: "Смущённое лицо"
      },
      worried: {
        code: "&#128543;",
        name_en: "Worried Face",
        name_ru: "Взволнованное лицо"
      },
      slightly_frowning_face: {
        code: "&#128577;",
        name_en: "Slightly Frowning Face",
        name_ru: "Немного хмурящееся лицо"
      },
      frowning_face: {
        code: "&#9785;",
        name_en: "Frowning Face",
        name_ru: "Хмурое лицо"
      },
      open_mouth: {
        code: "&#128558;",
        name_en: "Face with Open Mouth",
        name_ru: "Лицо с открытым ртом"
      },
      hushed: {
        code: "&#128559;",
        name_en: "Hushed Face",
        name_ru: "Потрясённое (приглушённое) лицо"
      },
      astonished: {
        code: "&#128562;",
        name_en: "Astonished Face",
        name_ru: "Изумлённое лицо"
      },
      flushed: {
        code: "&#128563;",
        name_en: "Flushed Face",
        name_ru: "Смущённое покрасневшее лицо"
      },
      pleading_face: {
        code: "&#129402;",
        name_en: "Pleading Face",
        name_ru: "Умоляющее лицо"
      },
      frowning: {
        code: "&#128550;",
        name_en: "Frowning Face with Open Mouth",
        name_ru: "Хмурящееся лицо с открытым ртом"
      },
      anguished: {
        code: "&#128551;",
        name_en: "Anguished Face",
        name_ru: "Мучительное лицо"
      },
      fearful: {
        code: "&#128552;",
        name_en: "Fearful Face",
        name_ru: "Испуганное лицо"
      },
      cold_sweat: {
        code: "&#128560;",
        name_en: "Anxious Face with Sweat",
        name_ru: "Лицо в холодном поту"
      },
      disappointed_relieved: {
        code: "&#128549;",
        name_en: "Sad but Relieved Face",
        name_ru: "Грустное, но с облегчением"
      },
      cry: {
        code: "&#128546;",
        name_en: "Crying Face",
        name_ru: "Плачущее лицо"
      },
      sob: {
        code: "&#128557;",
        name_en: "Loudly Crying Face",
        name_ru: "Рыдающее лицо"
      },
      scream: {
        code: "&#128561;",
        name_en: "Face Screaming in Fear",
        name_ru: "Лицо, кричащее от страха"
      },
      confounded: {
        code: "&#128534;",
        name_en: "Confounded Face",
        name_ru: "Растерянное лицо"
      },
      persevere: {
        code: "&#128547;",
        name_en: "Persevering Face",
        name_ru: "Упорное страдающее лицо"
      },
      disappointed: {
        code: "&#128542;",
        name_en: "Disappointed Face",
        name_ru: "Разочарованное лицо"
      },
      sweat: {
        code: "&#128531;",
        name_en: "Downcast Face with Sweat",
        name_ru: "Печальное лицо с каплей пота"
      },
      weary: {
        code: "&#128553;",
        name_en: "Weary Face",
        name_ru: "Изнурённое лицо"
      },
      tired_face: {
        code: "&#128555;",
        name_en: "Tired Face",
        name_ru: "Уставшее лицо"
      },
      triumph: {
        code: "&#128548;",
        name_en: "Face with Steam From Nose",
        name_ru: "Лицо с дымком из ноздрей (раздражение)"
      },
      rage: {
        code: "&#128545;",
        name_en: "Pouting Face",
        name_ru: "Разгневанное лицо"
      },
      angry: {
        code: "&#128544;",
        name_en: "Angry Face",
        name_ru: "Злое лицо"
      },
      cursing_face: {
        code: "&#129324;",
        name_en: "Face with Symbols on Mouth",
        name_ru: "Лицо, ругающееся бранью"
      },
      smiling_imp: {
        code: "&#128520;",
        name_en: "Smiling Face with Horns",
        name_ru: "Лицо-демон с рожками (улыбка)"
      },
      imp: {
        code: "&#128127;",
        name_en: "Angry Face with Horns",
        name_ru: "Злой демон с рожками"
      },
      skull: {
        code: "&#128128;",
        name_en: "Skull",
        name_ru: "Череп"
      },
      skull_and_crossbones: {
        code: "&#9760;",
        name_en: "Skull and Crossbones",
        name_ru: "Череп и кости"
      },
      poop: {
        code: "&#128169;",
        name_en: "Pile of Poo",
        name_ru: "Кучка какашки"
      },
      clown_face: {
        code: "&#129313;",
        name_en: "Clown Face",
        name_ru: "Лицо клоуна"
      },
      japanese_ogre: {
        code: "&#128121;",
        name_en: "Ogre",
        name_ru: "Японский Огр (они)"
      },
      japanese_goblin: {
        code: "&#128122;",
        name_en: "Goblin",
        name_ru: "Японский гоблин (тэнгу)"
      },
      ghost: {
        code: "&#128123;",
        name_en: "Ghost",
        name_ru: "Привидение"
      },
      alien: {
        code: "&#128125;",
        name_en: "Alien",
        name_ru: "Инопланетянин"
      },
      space_invader: {
        code: "&#128126;",
        name_en: "Alien Monster",
        name_ru: "Пиксельный монстрик (инопланетянин)"
      },
      robot: {
        code: "&#129302;",
        name_en: "Robot",
        name_ru: "Робот"
      },
      smiley_cat: {
        code: "&#128570;",
        name_en: "Grinning Cat",
        name_ru: "Улыбающаяся кошка"
      },
      smile_cat: {
        code: "&#128568;",
        name_en: "Grinning Cat with Smiling Eyes",
        name_ru: "Улыбающаяся кошка с прищуренными глазами"
      },
      joy_cat: {
        code: "&#128569;",
        name_en: "Cat with Tears of Joy",
        name_ru: "Кошка со слезами радости"
      },
      heart_eyes_cat: {
        code: "&#128571;",
        name_en: "Smiling Cat with Heart-Eyes",
        name_ru: "Кошка с сердечками вместо глаз"
      },
      smirk_cat: {
        code: "&#128572;",
        name_en: "Cat with Wry Smile",
        name_ru: "Кошка с хитрой ухмылкой"
      },
      kissing_cat: {
        code: "&#128573;",
        name_en: "Kissing Cat",
        name_ru: "Целующая кошка"
      },
      scream_cat: {
        code: "&#128576;",
        name_en: "Weary Cat",
        name_ru: "Кошка в шоке (испуганная)"
      },
      crying_cat_face: {
        code: "&#128575;",
        name_en: "Crying Cat",
        name_ru: "Плачущая кошка"
      },
      pouting_cat: {
        code: "&#128574;",
        name_en: "Pouting Cat",
        name_ru: "Кошка с недовольной гримасой"
      },
      see_no_evil: {
        code: "&#128584;",
        name_en: "See-No-Evil Monkey",
        name_ru: "Обезьяна, закрывающая глаза"
      },
      hear_no_evil: {
        code: "&#128585;",
        name_en: "Hear-No-Evil Monkey",
        name_ru: "Обезьяна, закрывающая уши"
      },
      speak_no_evil: {
        code: "&#128586;",
        name_en: "Speak-No-Evil Monkey",
        name_ru: "Обезьяна, закрывающая рот"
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
        name_ru: "След от поцелуя"
      },
      love_letter: {
        code: "&#128140;",
        name_en: "Love Letter",
        name_ru: "Любовное письмо"
      },
      cupid: {
        code: "&#128152;",
        name_en: "Heart with Arrow",
        name_ru: "Сердце со стрелой"
      },
      gift_heart: {
        code: "&#128157;",
        name_en: "Heart with Ribbon",
        name_ru: "Сердце с лентой"
      },
      sparkling_heart: {
        code: "&#128150;",
        name_en: "Sparkling Heart",
        name_ru: "Сверкающее сердце"
      },
      growing_heart: {
        code: "&#128151;",
        name_en: "Growing Heart",
        name_ru: "Растущее сердце"
      },
      beating_heart: {
        code: "&#128147;",
        name_en: "Beating Heart",
        name_ru: "Бьющееся сердце"
      },
      revolving_hearts: {
        code: "&#128158;",
        name_en: "Revolving Hearts",
        name_ru: "Вращающиеся сердца"
      },
      two_hearts: {
        code: "&#128149;",
        name_en: "Two Hearts",
        name_ru: "Два сердца"
      },
      heart_decoration: {
        code: "&#128159;",
        name_en: "Heart Decoration",
        name_ru: "Сердечный орнамент"
      },
      heavy_heart_exclamation: {
        code: "&#10083;",
        name_en: "Heavy Heart Exclamation",
        name_ru: "Сердечное восклицание"
      },
      broken_heart: {
        code: "&#128148;",
        name_en: "Broken Heart",
        name_ru: "Разбитое сердце"
      },
      heart: {
        code: "&#10084;",
        name_en: "Red Heart",
        name_ru: "Красное сердце"
      },
      orange_heart: {
        code: "&#129505;",
        name_en: "Orange Heart",
        name_ru: "Оранжевое сердце"
      },
      yellow_heart: {
        code: "&#128155;",
        name_en: "Yellow Heart",
        name_ru: "Жёлтое сердце"
      },
      green_heart: {
        code: "&#128154;",
        name_en: "Green Heart",
        name_ru: "Зелёное сердце"
      },
      blue_heart: {
        code: "&#128153;",
        name_en: "Blue Heart",
        name_ru: "Синее сердце"
      },
      purple_heart: {
        code: "&#128156;",
        name_en: "Purple Heart",
        name_ru: "Фиолетовое сердце"
      },
      black_heart: {
        code: "&#128420;",
        name_en: "Black Heart",
        name_ru: "Чёрное сердце"
      },
      hundred_points: {
        code: "&#128175;",
        name_en: "Hundred Points",
        name_ru: "Сто баллов (сто процентов)"
      },
      anger_symbol: {
        code: "&#128162;",
        name_en: "Anger Symbol",
        name_ru: "Символ злости"
      },
      collision: {
        code: "&#128165;",
        name_en: "Collision",
        name_ru: "Взрыв (Бум!)"
      },
      dizzy: {
        code: "&#128171;",
        name_en: "Dizzy",
        name_ru: "Головокружение (звёздочки)"
      },
      sweat_droplets: {
        code: "&#128166;",
        name_en: "Sweat Droplets",
        name_ru: "Капельки пота"
      },
      dashing_away: {
        code: "&#128168;",
        name_en: "Dashing Away",
        name_ru: "Шлейф движения (пар)"
      },
      hole: {
        code: "&#128371;",
        name_en: "Hole",
        name_ru: "Дыра"
      },
      bomb: {
        code: "&#128163;",
        name_en: "Bomb",
        name_ru: "Бомба"
      },
      speech_balloon: {
        code: "&#128172;",
        name_en: "Speech Balloon",
        name_ru: "Реплика (текстовый пузырь)"
      },
      eye_in_speech_bubble: {
        code: "&#128065;&#65039;&#8205;&#128488;&#65039;",
        name_en: "Eye in Speech Bubble",
        name_ru: "Глаз в облачке"
      },
      left_speech_bubble: {
        code: "&#128488;",
        name_en: "Left Speech Bubble",
        name_ru: "Облачко-реплика, смотрящее влево"
      },
      right_anger_bubble: {
        code: "&#128495;",
        name_en: "Right Anger Bubble",
        name_ru: "Злой пузырь (вправо)"
      },
      thought_balloon: {
        code: "&#128173;",
        name_en: "Thought Balloon",
        name_ru: "Мыслительный пузырь"
      },
      zzz: {
        code: "&#128164;",
        name_en: "Zzz",
        name_ru: "Сон (храп)"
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
        name_ru: "Машущая рука"
      },
      raised_back_of_hand: {
        code: "&#129306;",
        name_en: "Raised Back of Hand",
        name_ru: "Поднятая тыльная сторона руки"
      },
      hand_splayed: {
        code: "&#128400;",
        name_en: "Raised Hand with Fingers Splayed",
        name_ru: "Поднятая рука с растопыренными пальцами"
      },
      raised_hand: {
        code: "&#9995;",
        name_en: "Raised Hand",
        name_ru: "Поднятая рука (ладонь)"
      },
      vulcan_salute: {
        code: "&#128406;",
        name_en: "Vulcan Salute",
        name_ru: "Приветствие Вулкана (Спок)"
      },
      ok_hand: {
        code: "&#128076;",
        name_en: "OK Hand",
        name_ru: "Жест «ОК»"
      },
      v_hand: {
        code: "&#9996;",
        name_en: "Victory Hand",
        name_ru: "Жест «Победа» (V)"
      },
      crossed_fingers: {
        code: "&#129310;",
        name_en: "Crossed Fingers",
        name_ru: "Скрещенные пальцы (на удачу)"
      },
      love_you_gesture: {
        code: "&#129311;",
        name_en: "Love-You Gesture",
        name_ru: "Жест «I love you»"
      },
      sign_of_the_horns: {
        code: "&#129304;",
        name_en: "Sign of the Horns",
        name_ru: "Рок-жест (коза)"
      },
      call_me_hand: {
        code: "&#129305;",
        name_en: "Call Me Hand",
        name_ru: "Жест «позвони мне»"
      },
      point_left: {
        code: "&#128072;",
        name_en: "Backhand Index Pointing Left",
        name_ru: "Указательным пальцем влево"
      },
      point_right: {
        code: "&#128073;",
        name_en: "Backhand Index Pointing Right",
        name_ru: "Указательным пальцем вправо"
      },
      point_up_2: {
        code: "&#128070;",
        name_en: "Backhand Index Pointing Up",
        name_ru: "Указательным пальцем вверх (обратная ладонь)"
      },
      middle_finger: {
        code: "&#128405;",
        name_en: "Middle Finger",
        name_ru: "Средний палец"
      },
      point_down: {
        code: "&#128071;",
        name_en: "Backhand Index Pointing Down",
        name_ru: "Указательным пальцем вниз (обратная ладонь)"
      },
      point_up: {
        code: "&#9757;",
        name_en: "Index Pointing Up",
        name_ru: "Указательный палец вверх"
      },
      thumbs_up: {
        code: "&#128077;",
        name_en: "Thumbs Up",
        name_ru: "Большой палец вверх (лайк)"
      },
      thumbs_down: {
        code: "&#128078;",
        name_en: "Thumbs Down",
        name_ru: "Большой палец вниз (дизлайк)"
      },
      fist_raised: {
        code: "&#9994;",
        name_en: "Raised Fist",
        name_ru: "Поднятый кулак"
      },
      fist_oncoming: {
        code: "&#128074;",
        name_en: "Oncoming Fist",
        name_ru: "Кулак вперёд (бокс)"
      },
      fist_left: {
        code: "&#129307;",
        name_en: "Left-Facing Fist",
        name_ru: "Кулак, направленный влево"
      },
      fist_right: {
        code: "&#129308;",
        name_en: "Right-Facing Fist",
        name_ru: "Кулак, направленный вправо"
      },
      clap: {
        code: "&#128079;",
        name_en: "Clapping Hands",
        name_ru: "Аплодисменты"
      },
      raised_hands: {
        code: "&#128588;",
        name_en: "Raising Hands",
        name_ru: "Руки, поднятые вверх (ура!)"
      },
      open_hands: {
        code: "&#128080;",
        name_en: "Open Hands",
        name_ru: "Открытые ладони"
      },
      palms_up_together: {
        code: "&#129330;",
        name_en: "Palms Up Together",
        name_ru: "Ладони вместе (чашечкой)"
      },
      handshake: {
        code: "&#129309;",
        name_en: "Handshake",
        name_ru: "Рукопожатие"
      },
      pray: {
        code: "&#128591;",
        name_en: "Folded Hands",
        name_ru: "Сложенные руки (молитва / просьба)"
      },
      writing_hand: {
        code: "&#9997;",
        name_en: "Writing Hand",
        name_ru: "Пишущая рука"
      },
      nail_care: {
        code: "&#128133;",
        name_en: "Nail Polish",
        name_ru: "Красить ногти (рука)"
      },
      selfie: {
        code: "&#129331;",
        name_en: "Selfie",
        name_ru: "Селфи (рука с телефоном)"
      },
      muscle: {
        code: "&#128170;",
        name_en: "Flexed Biceps",
        name_ru: "Сгиб biceps (сила)"
      },
      leg: {
        code: "&#129461;",
        name_en: "Leg",
        name_ru: "Нога"
      },
      foot: {
        code: "&#129462;",
        name_en: "Foot",
        name_ru: "Стопа"
      },
      ear: {
        code: "&#128066;",
        name_en: "Ear",
        name_ru: "Ухо"
      },
      nose: {
        code: "&#128067;",
        name_en: "Nose",
        name_ru: "Нос"
      },
      brain: {
        code: "&#129504;",
        name_en: "Brain",
        name_ru: "Мозг"
      },
      tooth: {
        code: "&#129463;",
        name_en: "Tooth",
        name_ru: "Зуб"
      },
      bone: {
        code: "&#129460;",
        name_en: "Bone",
        name_ru: "Кость"
      },
      eyes: {
        code: "&#128064;",
        name_en: "Eyes",
        name_ru: "Глаза"
      },
      eye: {
        code: "&#128065;",
        name_en: "Eye",
        name_ru: "Глаз"
      },
      tongue: {
        code: "&#128069;",
        name_en: "Tongue",
        name_ru: "Язык"
      },
      lips: {
        code: "&#128068;",
        name_en: "Mouth",
        name_ru: "Губы (рот)"
      },
      baby: {
        code: "&#128118;",
        name_en: "Baby",
        name_ru: "Младенец"
      },
      child: {
        code: "&#129490;",
        name_en: "Child",
        name_ru: "Ребёнок"
      },
      boy: {
        code: "&#128102;",
        name_en: "Boy",
        name_ru: "Мальчик"
      },
      girl: {
        code: "&#128103;",
        name_en: "Girl",
        name_ru: "Девочка"
      },
      adult: {
        code: "&#129489;",
        name_en: "Person",
        name_ru: "Взрослый (человек)"
      },
      blond_person: {
        code: "&#128113;",
        name_en: "Person: Blond Hair",
        name_ru: "Человек с светлыми волосами"
      },
      man: {
        code: "&#128104;",
        name_en: "Man",
        name_ru: "Мужчина"
      },
      blond_man: {
        code: "&#128113;&#8205;&#9794;&#65039;",
        name_en: "Man: Blond Hair",
        name_ru: "Мужчина со светлыми волосами"
      },
      man_red_hair: {
        code: "&#128104;&#8205;&#129456;",
        name_en: "Man: Red Hair",
        name_ru: "Мужчина с рыжими волосами"
      },
      man_curly_hair: {
        code: "&#128104;&#8205;&#129457;",
        name_en: "Man: Curly Hair",
        name_ru: "Мужчина с кудрявыми волосами"
      },
      man_white_hair: {
        code: "&#128104;&#8205;&#129459;",
        name_en: "Man: White Hair",
        name_ru: "Мужчина с седыми волосами"
      },
      man_bald: {
        code: "&#128104;&#8205;&#129458;",
        name_en: "Man: Bald",
        name_ru: "Мужчина лысый"
      },
      bearded_person: {
        code: "&#129492;",
        name_en: "Person: Beard",
        name_ru: "Человек с бородой"
      },
      woman: {
        code: "&#128105;",
        name_en: "Woman",
        name_ru: "Женщина"
      },
      blond_woman: {
        code: "&#128113;&#8205;&#9792;&#65039;",
        name_en: "Woman: Blond Hair",
        name_ru: "Женщина со светлыми волосами"
      },
      woman_red_hair: {
        code: "&#128105;&#8205;&#129456;",
        name_en: "Woman: Red Hair",
        name_ru: "Женщина с рыжими волосами"
      },
      woman_curly_hair: {
        code: "&#128105;&#8205;&#129457;",
        name_en: "Woman: Curly Hair",
        name_ru: "Женщина с кудрявыми волосами"
      },
      woman_white_hair: {
        code: "&#128105;&#8205;&#129459;",
        name_en: "Woman: White Hair",
        name_ru: "Женщина с седыми волосами"
      },
      woman_bald: {
        code: "&#128105;&#8205;&#129458;",
        name_en: "Woman: Bald",
        name_ru: "Женщина лысая"
      },
      older_adult: {
        code: "&#129491;",
        name_en: "Older Person",
        name_ru: "Пожилой человек"
      },
      old_man: {
        code: "&#128116;",
        name_en: "Old Man",
        name_ru: "Старик"
      },
      old_woman: {
        code: "&#128117;",
        name_en: "Old Woman",
        name_ru: "Старушка"
      },
      person_frowning: {
        code: "&#128589;",
        name_en: "Person Frowning",
        name_ru: "Хмурящийся человек"
      },
      man_frowning: {
        code: "&#128589;&#8205;&#9794;&#65039;",
        name_en: "Man Frowning",
        name_ru: "Мужчина, хмурящийся"
      },
      woman_frowning: {
        code: "&#128589;&#8205;&#9792;&#65039;",
        name_en: "Woman Frowning",
        name_ru: "Женщина, хмурящаяся"
      },
      person_pouting: {
        code: "&#128590;",
        name_en: "Person Pouting",
        name_ru: "Надутый (сердитый) человек"
      },
      man_pouting: {
        code: "&#128590;&#8205;&#9794;&#65039;",
        name_en: "Man Pouting",
        name_ru: "Мужчина, надутый (сердитый)"
      },
      woman_pouting: {
        code: "&#128590;&#8205;&#9792;&#65039;",
        name_en: "Woman Pouting",
        name_ru: "Женщина, надутый (сердитый) вид"
      },
      person_gesturing_no: {
        code: "&#128581;",
        name_en: "Person Gesturing No",
        name_ru: "Человек, показывающий «нет»"
      },
      man_gesturing_no: {
        code: "&#128581;&#8205;&#9794;&#65039;",
        name_en: "Man Gesturing No",
        name_ru: "Мужчина, показывающий «нет»"
      },
      woman_gesturing_no: {
        code: "&#128581;&#8205;&#9792;&#65039;",
        name_en: "Woman Gesturing No",
        name_ru: "Женщина, показывающая «нет»"
      },
      person_gesturing_ok: {
        code: "&#128582;",
        name_en: "Person Gesturing OK",
        name_ru: "Человек, показывающий «ок»"
      },
      man_gesturing_ok: {
        code: "&#128582;&#8205;&#9794;&#65039;",
        name_en: "Man Gesturing OK",
        name_ru: "Мужчина, показывающий «ок»"
      },
      woman_gesturing_ok: {
        code: "&#128582;&#8205;&#9792;&#65039;",
        name_en: "Woman Gesturing OK",
        name_ru: "Женщина, показывающая «ок»"
      },
      person_tipping_hand: {
        code: "&#128129;",
        name_en: "Person Tipping Hand",
        name_ru: "Человек, показывающий рукой (информирует)"
      },
      man_tipping_hand: {
        code: "&#128129;&#8205;&#9794;&#65039;",
        name_en: "Man Tipping Hand",
        name_ru: "Мужчина, показывающий рукой (официант)"
      },
      woman_tipping_hand: {
        code: "&#128129;&#8205;&#9792;&#65039;",
        name_en: "Woman Tipping Hand",
        name_ru: "Женщина, показывающая рукой (официантка)"
      },
      person_raising_hand: {
        code: "&#128587;",
        name_en: "Person Raising Hand",
        name_ru: "Человек, поднимающий руку"
      },
      man_raising_hand: {
        code: "&#128587;&#8205;&#9794;&#65039;",
        name_en: "Man Raising Hand",
        name_ru: "Мужчина, поднимающий руку"
      },
      woman_raising_hand: {
        code: "&#128587;&#8205;&#9792;&#65039;",
        name_en: "Woman Raising Hand",
        name_ru: "Женщина, поднимающая руку"
      },
      person_bowing: {
        code: "&#128583;",
        name_en: "Person Bowing",
        name_ru: "Человек кланяется"
      },
      man_bowing: {
        code: "&#128583;&#8205;&#9794;&#65039;",
        name_en: "Man Bowing",
        name_ru: "Мужчина, кланяющийся"
      },
      woman_bowing: {
        code: "&#128583;&#8205;&#9792;&#65039;",
        name_en: "Woman Bowing",
        name_ru: "Женщина, кланяющаяся"
      },
      facepalm: {
        code: "&#129318;",
        name_en: "Person Facepalming",
        name_ru: "Человек, делающий фейспалм"
      },
      man_facepalming: {
        code: "&#129318;&#8205;&#9794;&#65039;",
        name_en: "Man Facepalming",
        name_ru: "Мужчина, делающий фейспалм"
      },
      woman_facepalming: {
        code: "&#129318;&#8205;&#9792;&#65039;",
        name_en: "Woman Facepalming",
        name_ru: "Женщина, делающая фейспалм"
      },
      shrug: {
        code: "&#129335;",
        name_en: "Person Shrugging",
        name_ru: "Человек, пожимающий плечами"
      },
      man_shrug: {
        code: "&#129335;&#8205;&#9794;&#65039;",
        name_en: "Man Shrugging",
        name_ru: "Мужчина, пожимающий плечами"
      },
      woman_shrug: {
        code: "&#129335;&#8205;&#9792;&#65039;",
        name_en: "Woman Shrugging",
        name_ru: "Женщина, пожимающая плечами"
      },
      man_health_worker: {
        code: "&#128104;&#8205;&#9877;&#65039;",
        name_en: "Man Health Worker",
        name_ru: "Мужчина‑медработник"
      },
      woman_health_worker: {
        code: "&#128105;&#8205;&#9877;&#65039;",
        name_en: "Woman Health Worker",
        name_ru: "Женщина‑медработник"
      },
      man_student: {
        code: "&#128104;&#8205;&#127891;",
        name_en: "Man Student",
        name_ru: "Мужчина‑студент"
      },
      woman_student: {
        code: "&#128105;&#8205;&#127891;",
        name_en: "Woman Student",
        name_ru: "Женщина‑студентка"
      },
      man_teacher: {
        code: "&#128104;&#8205;&#127979;",
        name_en: "Man Teacher",
        name_ru: "Мужчина‑учитель"
      },
      woman_teacher: {
        code: "&#128105;&#8205;&#127979;",
        name_en: "Woman Teacher",
        name_ru: "Женщина‑учительница"
      },
      man_judge: {
        code: "&#128104;&#8205;&#9878;&#65039;",
        name_en: "Man Judge",
        name_ru: "Мужчина‑судья"
      },
      woman_judge: {
        code: "&#128105;&#8205;&#9878;&#65039;",
        name_en: "Woman Judge",
        name_ru: "Женщина‑судья"
      },
      man_farmer: {
        code: "&#128104;&#8205;&#127806;",
        name_en: "Man Farmer",
        name_ru: "Мужчина‑фермер"
      },
      woman_farmer: {
        code: "&#128105;&#8205;&#127806;",
        name_en: "Woman Farmer",
        name_ru: "Женщина‑фермер"
      },
      man_cook: {
        code: "&#128104;&#8205;&#127859;",
        name_en: "Man Cook",
        name_ru: "Мужчина‑повар"
      },
      woman_cook: {
        code: "&#128105;&#8205;&#127859;",
        name_en: "Woman Cook",
        name_ru: "Женщина‑повар"
      },
      man_mechanic: {
        code: "&#128104;&#8205;&#128295;",
        name_en: "Man Mechanic",
        name_ru: "Мужчина‑механик"
      },
      woman_mechanic: {
        code: "&#128105;&#8205;&#128295;",
        name_en: "Woman Mechanic",
        name_ru: "Женщина‑механик"
      },
      man_factory_worker: {
        code: "&#128104;&#8205;&#127981;",
        name_en: "Man Factory Worker",
        name_ru: "Мужчина‑рабочий (фабрика)"
      },
      woman_factory_worker: {
        code: "&#128105;&#8205;&#127981;",
        name_en: "Woman Factory Worker",
        name_ru: "Женщина‑рабочая (фабрика)"
      },
      man_office_worker: {
        code: "&#128104;&#8205;&#128188;",
        name_en: "Man Office Worker",
        name_ru: "Мужчина‑офисный работник"
      },
      woman_office_worker: {
        code: "&#128105;&#8205;&#128188;",
        name_en: "Woman Office Worker",
        name_ru: "Женщина‑офисный работник"
      },
      man_scientist: {
        code: "&#128104;&#8205;&#128300;",
        name_en: "Man Scientist",
        name_ru: "Мужчина‑учёный"
      },
      woman_scientist: {
        code: "&#128105;&#8205;&#128300;",
        name_en: "Woman Scientist",
        name_ru: "Женщина‑учёная"
      },
      man_technologist: {
        code: "&#128104;&#8205;&#128187;",
        name_en: "Man Technologist",
        name_ru: "Мужчина‑айтишник"
      },
      woman_technologist: {
        code: "&#128105;&#8205;&#128187;",
        name_en: "Woman Technologist",
        name_ru: "Женщина‑айтишница"
      },
      man_singer: {
        code: "&#128104;&#8205;&#127908;",
        name_en: "Man Singer",
        name_ru: "Мужчина‑певец"
      },
      woman_singer: {
        code: "&#128105;&#8205;&#127908;",
        name_en: "Woman Singer",
        name_ru: "Женщина‑певица"
      },
      man_artist: {
        code: "&#128104;&#8205;&#127912;",
        name_en: "Man Artist",
        name_ru: "Мужчина‑художник"
      },
      woman_artist: {
        code: "&#128105;&#8205;&#127912;",
        name_en: "Woman Artist",
        name_ru: "Женщина‑художница"
      },
      man_pilot: {
        code: "&#128104;&#8205;&#9992;&#65039;",
        name_en: "Man Pilot",
        name_ru: "Мужчина‑пилот"
      },
      woman_pilot: {
        code: "&#128105;&#8205;&#9992;&#65039;",
        name_en: "Woman Pilot",
        name_ru: "Женщина‑пилот"
      },
      man_astronaut: {
        code: "&#128104;&#8205;&#128640;",
        name_en: "Man Astronaut",
        name_ru: "Мужчина‑космонавт"
      },
      woman_astronaut: {
        code: "&#128105;&#8205;&#128640;",
        name_en: "Woman Astronaut",
        name_ru: "Женщина‑космонавт"
      },
      man_firefighter: {
        code: "&#128104;&#8205;&#128658;",
        name_en: "Man Firefighter",
        name_ru: "Мужчина‑пожарный"
      },
      woman_firefighter: {
        code: "&#128105;&#8205;&#128658;",
        name_en: "Woman Firefighter",
        name_ru: "Женщина‑пожарная"
      },
      police_officer: {
        code: "&#128110;",
        name_en: "Police Officer",
        name_ru: "Полицейский (без гендера)"
      },
      man_police_officer: {
        code: "&#128110;&#8205;&#9794;&#65039;",
        name_en: "Man Police Officer",
        name_ru: "Мужчина‑полицейский"
      },
      woman_police_officer: {
        code: "&#128110;&#8205;&#9792;&#65039;",
        name_en: "Woman Police Officer",
        name_ru: "Женщина‑полицейский"
      },
      detective: {
        code: "&#128373;",
        name_en: "Detective",
        name_ru: "Детектив (без гендера)"
      },
      man_detective: {
        code: "&#128373;&#65039;&#8205;&#9794;&#65039;",
        name_en: "Man Detective",
        name_ru: "Мужчина‑детектив"
      },
      woman_detective: {
        code: "&#128373;&#65039;&#8205;&#9792;&#65039;",
        name_en: "Woman Detective",
        name_ru: "Женщина‑детектив"
      },
      guard: {
        code: "&#128130;",
        name_en: "Guard",
        name_ru: "Гвардеец (без гендера)"
      },
      man_guard: {
        code: "&#128130;&#8205;&#9794;&#65039;",
        name_en: "Man Guard",
        name_ru: "Мужчина‑гвардеец"
      },
      woman_guard: {
        code: "&#128130;&#8205;&#9792;&#65039;",
        name_en: "Woman Guard",
        name_ru: "Женщина‑гвардеец"
      },
      construction_worker: {
        code: "&#128119;",
        name_en: "Construction Worker",
        name_ru: "Строитель (без гендера)"
      },
      man_construction_worker: {
        code: "&#128119;&#8205;&#9794;&#65039;",
        name_en: "Man Construction Worker",
        name_ru: "Мужчина‑строитель"
      },
      woman_construction_worker: {
        code: "&#128119;&#8205;&#9792;&#65039;",
        name_en: "Woman Construction Worker",
        name_ru: "Женщина‑строитель"
      },
      prince: {
        code: "&#129332;",
        name_en: "Prince",
        name_ru: "Принц"
      },
      princess: {
        code: "&#128120;",
        name_en: "Princess",
        name_ru: "Принцесса"
      },
      person_wearing_turban: {
        code: "&#128115;",
        name_en: "Person Wearing Turban",
        name_ru: "Человек в тюрбане"
      },
      man_wearing_turban: {
        code: "&#128115;&#8205;&#9794;&#65039;",
        name_en: "Man Wearing Turban",
        name_ru: "Мужчина в тюрбане"
      },
      woman_wearing_turban: {
        code: "&#128115;&#8205;&#9792;&#65039;",
        name_en: "Woman Wearing Turban",
        name_ru: "Женщина в тюрбане"
      },
      man_with_chinese_cap: {
        code: "&#128114;",
        name_en: "Man with Chinese Cap",
        name_ru: "Мужчина в китайской шапочке"
      },
      woman_with_headscarf: {
        code: "&#129493;",
        name_en: "Woman with Headscarf",
        name_ru: "Женщина в хиджабе/платке"
      },
      man_in_tuxedo: {
        code: "&#129333;",
        name_en: "Man in Tuxedo",
        name_ru: "Жених (в смокинге)"
      },
      bride_with_veil: {
        code: "&#128112;",
        name_en: "Bride with Veil",
        name_ru: "Невеста (с фатой)"
      },
      pregnant_woman: {
        code: "&#129328;",
        name_en: "Pregnant Woman",
        name_ru: "Беременная женщина"
      },
      breast_feeding: {
        code: "&#129329;",
        name_en: "Breast-Feeding",
        name_ru: "Кормление грудью"
      },
      baby_angel: {
        code: "&#128124;",
        name_en: "Baby Angel",
        name_ru: "Младенец‑ангел"
      },
      santa: {
        code: "&#127877;",
        name_en: "Santa Claus",
        name_ru: "Дед Мороз (Санта)"
      },
      mrs_claus: {
        code: "&#129334;",
        name_en: "Mrs. Claus",
        name_ru: "Миссис Клаус"
      },
      superhero: {
        code: "&#129464;",
        name_en: "Superhero",
        name_ru: "Супергерой (без гендера)"
      },
      man_superhero: {
        code: "&#129464;&#8205;&#9794;&#65039;",
        name_en: "Man Superhero",
        name_ru: "Супергерой‑мужчина"
      },
      woman_superhero: {
        code: "&#129464;&#8205;&#9792;&#65039;",
        name_en: "Woman Superhero",
        name_ru: "Супергерой‑женщина"
      },
      supervillain: {
        code: "&#129465;",
        name_en: "Supervillain",
        name_ru: "Суперзлодей (без гендера)"
      },
      man_supervillain: {
        code: "&#129465;&#8205;&#9794;&#65039;",
        name_en: "Man Supervillain",
        name_ru: "Суперзлодей‑мужчина"
      },
      woman_supervillain: {
        code: "&#129465;&#8205;&#9792;&#65039;",
        name_en: "Woman Supervillain",
        name_ru: "Суперзлодей‑женщина"
      },
      mage: {
        code: "&#129497;",
        name_en: "Mage",
        name_ru: "Маг (без гендера)"
      },
      man_mage: {
        code: "&#129497;&#8205;&#9794;&#65039;",
        name_en: "Man Mage",
        name_ru: "Мужчина‑маг"
      },
      woman_mage: {
        code: "&#129497;&#8205;&#9792;&#65039;",
        name_en: "Woman Mage",
        name_ru: "Женщина‑маг"
      },
      fairy: {
        code: "&#129498;",
        name_en: "Fairy",
        name_ru: "Фея (без гендера)"
      },
      man_fairy: {
        code: "&#129498;&#8205;&#9794;&#65039;",
        name_en: "Man Fairy",
        name_ru: "Мужчина‑фея"
      },
      woman_fairy: {
        code: "&#129498;&#8205;&#9792;&#65039;",
        name_en: "Woman Fairy",
        name_ru: "Женщина‑фея"
      },
      vampire: {
        code: "&#129499;",
        name_en: "Vampire",
        name_ru: "Вампир (без гендера)"
      },
      man_vampire: {
        code: "&#129499;&#8205;&#9794;&#65039;",
        name_en: "Man Vampire",
        name_ru: "Мужчина‑вампир"
      },
      woman_vampire: {
        code: "&#129499;&#8205;&#9792;&#65039;",
        name_en: "Woman Vampire",
        name_ru: "Женщина‑вампир"
      },
      merperson: {
        code: "&#129500;",
        name_en: "Merperson",
        name_ru: "Русал(к)а (без гендера)"
      },
      merman: {
        code: "&#129500;&#8205;&#9794;&#65039;",
        name_en: "Merman",
        name_ru: "Русал (мужчина)"
      },
      mermaid: {
        code: "&#129500;&#8205;&#9792;&#65039;",
        name_en: "Mermaid",
        name_ru: "Русалка (женщина)"
      },
      elf: {
        code: "&#129501;",
        name_en: "Elf",
        name_ru: "Эльф (без гендера)"
      },
      man_elf: {
        code: "&#129501;&#8205;&#9794;&#65039;",
        name_en: "Man Elf",
        name_ru: "Эльф‑мужчина"
      },
      woman_elf: {
        code: "&#129501;&#8205;&#9792;&#65039;",
        name_en: "Woman Elf",
        name_ru: "Эльф‑женщина"
      },
      genie: {
        code: "&#129502;",
        name_en: "Genie",
        name_ru: "Джин (без гендера)"
      },
      man_genie: {
        code: "&#129502;&#8205;&#9794;&#65039;",
        name_en: "Man Genie",
        name_ru: "Джин‑мужчина"
      },
      woman_genie: {
        code: "&#129502;&#8205;&#9792;&#65039;",
        name_en: "Woman Genie",
        name_ru: "Джин‑женщина"
      },
      zombie: {
        code: "&#129503;",
        name_en: "Zombie",
        name_ru: "Зомби (без гендера)"
      },
      man_zombie: {
        code: "&#129503;&#8205;&#9794;&#65039;",
        name_en: "Man Zombie",
        name_ru: "Зомби‑мужчина"
      },
      woman_zombie: {
        code: "&#129503;&#8205;&#9792;&#65039;",
        name_en: "Woman Zombie",
        name_ru: "Зомби‑женщина"
      },
      person_getting_massage: {
        code: "&#128134;",
        name_en: "Person Getting Massage",
        name_ru: "Человек, которому делают массаж"
      },
      man_getting_massage: {
        code: "&#128134;&#8205;&#9794;&#65039;",
        name_en: "Man Getting Massage",
        name_ru: "Мужчина, которому делают массаж"
      },
      woman_getting_massage: {
        code: "&#128134;&#8205;&#9792;&#65039;",
        name_en: "Woman Getting Massage",
        name_ru: "Женщина, которой делают массаж"
      },
      person_getting_haircut: {
        code: "&#128135;",
        name_en: "Person Getting Haircut",
        name_ru: "Человек, которого стригут"
      },
      man_getting_haircut: {
        code: "&#128135;&#8205;&#9794;&#65039;",
        name_en: "Man Getting Haircut",
        name_ru: "Мужчина, которого стригут"
      },
      woman_getting_haircut: {
        code: "&#128135;&#8205;&#9792;&#65039;",
        name_en: "Woman Getting Haircut",
        name_ru: "Женщина, которую стригут"
      },
      person_walking: {
        code: "&#128694;",
        name_en: "Person Walking",
        name_ru: "Человек, идущий пешком"
      },
      man_walking: {
        code: "&#128694;&#8205;&#9794;&#65039;",
        name_en: "Man Walking",
        name_ru: "Мужчина, идущий пешком"
      },
      woman_walking: {
        code: "&#128694;&#8205;&#9792;&#65039;",
        name_en: "Woman Walking",
        name_ru: "Женщина, идущая пешком"
      },
      person_running: {
        code: "&#127939;",
        name_en: "Person Running",
        name_ru: "Человек, бегущий"
      },
      man_running: {
        code: "&#127939;&#8205;&#9794;&#65039;",
        name_en: "Man Running",
        name_ru: "Бегущий мужчина"
      },
      woman_running: {
        code: "&#127939;&#8205;&#9792;&#65039;",
        name_en: "Woman Running",
        name_ru: "Бегущая женщина"
      },
      woman_dancing: {
        code: "&#128131;",
        name_en: "Woman Dancing",
        name_ru: "Танцующая женщина"
      },
      man_dancing: {
        code: "&#128378;",
        name_en: "Man Dancing",
        name_ru: "Танцующий мужчина"
      },
      man_in_business_suit_levitating: {
        code: "&#128372;",
        name_en: "Man in Suit Levitating",
        name_ru: "Мужчина в костюме, парящий"
      },
      people_with_bunny_ears: {
        code: "&#128111;",
        name_en: "People with Bunny Ears",
        name_ru: "Люди с ушками кролика"
      },
      men_with_bunny_ears: {
        code: "&#128111;&#8205;&#9794;&#65039;",
        name_en: "Men with Bunny Ears",
        name_ru: "Мужчины с кроличьими ушками"
      },
      women_with_bunny_ears: {
        code: "&#128111;&#8205;&#9792;&#65039;",
        name_en: "Women with Bunny Ears",
        name_ru: "Женщины с кроличьими ушками"
      },
      person_in_steamy_room: {
        code: "&#129494;",
        name_en: "Person in Steamy Room",
        name_ru: "Человек в бане/парилке"
      },
      man_in_steamy_room: {
        code: "&#129494;&#8205;&#9794;&#65039;",
        name_en: "Man in Steamy Room",
        name_ru: "Мужчина в бане/парилке"
      },
      woman_in_steamy_room: {
        code: "&#129494;&#8205;&#9792;&#65039;",
        name_en: "Woman in Steamy Room",
        name_ru: "Женщина в бане/парилке"
      },
      person_climbing: {
        code: "&#129495;",
        name_en: "Person Climbing",
        name_ru: "Человек, занимающийся скалолазанием"
      },
      man_climbing: {
        code: "&#129495;&#8205;&#9794;&#65039;",
        name_en: "Man Climbing",
        name_ru: "Мужчина-скалолаз"
      },
      woman_climbing: {
        code: "&#129495;&#8205;&#9792;&#65039;",
        name_en: "Woman Climbing",
        name_ru: "Женщина-скалолаз"
      },
      person_fencing: {
        code: "&#129338;",
        name_en: "Person Fencing",
        name_ru: "Человек (фехтование)"
      },
      horse_racing: {
        code: "&#127943;",
        name_en: "Horse Racing",
        name_ru: "Скачки (на лошадях)"
      },
      skier: {
        code: "&#9975;",
        name_en: "Skier",
        name_ru: "Лыжник"
      },
      snowboarder: {
        code: "&#127938;",
        name_en: "Snowboarder",
        name_ru: "Сноубордист"
      },
      person_golfing: {
        code: "&#127948;",
        name_en: "Person Golfing",
        name_ru: "Человек, играющий в гольф"
      },
      man_golfing: {
        code: "&#127948;&#65039;&#8205;&#9794;&#65039;",
        name_en: "Man Golfing",
        name_ru: "Мужчина, играющий в гольф"
      },
      woman_golfing: {
        code: "&#127948;&#65039;&#8205;&#9792;&#65039;",
        name_en: "Woman Golfing",
        name_ru: "Женщина, играющая в гольф"
      },
      person_surfing: {
        code: "&#127940;",
        name_en: "Person Surfing",
        name_ru: "Человек, занимающийся серфингом"
      },
      man_surfing: {
        code: "&#127940;&#8205;&#9794;&#65039;",
        name_en: "Man Surfing",
        name_ru: "Мужчина-сёрфер"
      },
      woman_surfing: {
        code: "&#127940;&#8205;&#9792;&#65039;",
        name_en: "Woman Surfing",
        name_ru: "Женщина-сёрфер"
      },
      person_rowing_boat: {
        code: "&#128675;",
        name_en: "Person Rowing Boat",
        name_ru: "Человек в лодке (гребля)"
      },
      man_rowing_boat: {
        code: "&#128675;&#8205;&#9794;&#65039;",
        name_en: "Man Rowing Boat",
        name_ru: "Мужчина гребёт на лодке"
      },
      woman_rowing_boat: {
        code: "&#128675;&#8205;&#9792;&#65039;",
        name_en: "Woman Rowing Boat",
        name_ru: "Женщина гребёт на лодке"
      },
      person_swimming: {
        code: "&#127946;",
        name_en: "Person Swimming",
        name_ru: "Человек, плавающий"
      },
      man_swimming: {
        code: "&#127946;&#8205;&#9794;&#65039;",
        name_en: "Man Swimming",
        name_ru: "Мужчина, плавающий"
      },
      woman_swimming: {
        code: "&#127946;&#8205;&#9792;&#65039;",
        name_en: "Woman Swimming",
        name_ru: "Женщина, плавающая"
      },
      person_bouncing_ball: {
        code: "&#9977;",
        name_en: "Person Bouncing Ball",
        name_ru: "Человек (баскетбол)"
      },
      man_bouncing_ball: {
        code: "&#9977;&#65039;&#8205;&#9794;&#65039;",
        name_en: "Man Bouncing Ball",
        name_ru: "Мужчина, играющий в баскетбол"
      },
      woman_bouncing_ball: {
        code: "&#9977;&#65039;&#8205;&#9792;&#65039;",
        name_en: "Woman Bouncing Ball",
        name_ru: "Женщина, играющая в баскетбол"
      },
      person_lifting_weights: {
        code: "&#127947;",
        name_en: "Person Lifting Weights",
        name_ru: "Человек, поднимающий штангу"
      },
      man_lifting_weights: {
        code: "&#127947;&#65039;&#8205;&#9794;&#65039;",
        name_en: "Man Lifting Weights",
        name_ru: "Мужчина, поднимающий штангу"
      },
      woman_lifting_weights: {
        code: "&#127947;&#65039;&#8205;&#9792;&#65039;",
        name_en: "Woman Lifting Weights",
        name_ru: "Женщина, поднимающая штангу"
      },
      person_biking: {
        code: "&#128692;",
        name_en: "Person Biking",
        name_ru: "Человек на велосипеде"
      },
      man_biking: {
        code: "&#128692;&#8205;&#9794;&#65039;",
        name_en: "Man Biking",
        name_ru: "Мужчина на велосипеде"
      },
      woman_biking: {
        code: "&#128692;&#8205;&#9792;&#65039;",
        name_en: "Woman Biking",
        name_ru: "Женщина на велосипеде"
      },
      person_mountain_biking: {
        code: "&#128693;",
        name_en: "Person Mountain Biking",
        name_ru: "Маунтинбайкер (неопределённый пол)"
      },
      man_mountain_biking: {
        code: "&#128693;&#8205;&#9794;&#65039;",
        name_en: "Man Mountain Biking",
        name_ru: "Мужчина-маунтинбайкер"
      },
      woman_mountain_biking: {
        code: "&#128693;&#8205;&#9792;&#65039;",
        name_en: "Woman Mountain Biking",
        name_ru: "Женщина-маунтинбайкер"
      },
      person_cartwheeling: {
        code: "&#129336;",
        name_en: "Person Cartwheeling",
        name_ru: "Человек, делающий колесо"
      },
      man_cartwheeling: {
        code: "&#129336;&#8205;&#9794;&#65039;",
        name_en: "Man Cartwheeling",
        name_ru: "Мужчина, делающий колесо"
      },
      woman_cartwheeling: {
        code: "&#129336;&#8205;&#9792;&#65039;",
        name_en: "Woman Cartwheeling",
        name_ru: "Женщина, делающая колесо"
      },
      people_wrestling: {
        code: "&#129340;",
        name_en: "People Wrestling",
        name_ru: "Люди, занимающиеся борьбой"
      },
      men_wrestling: {
        code: "&#129340;&#8205;&#9794;&#65039;",
        name_en: "Men Wrestling",
        name_ru: "Мужчины, занимающиеся борьбой"
      },
      women_wrestling: {
        code: "&#129340;&#8205;&#9792;&#65039;",
        name_en: "Women Wrestling",
        name_ru: "Женщины, занимающиеся борьбой"
      },
      person_playing_water_polo: {
        code: "&#129341;",
        name_en: "Person Playing Water Polo",
        name_ru: "Человек, играющий в водное поло"
      },
      man_playing_water_polo: {
        code: "&#129341;&#8205;&#9794;&#65039;",
        name_en: "Man Playing Water Polo",
        name_ru: "Мужчина, играющий в водное поло"
      },
      woman_playing_water_polo: {
        code: "&#129341;&#8205;&#9792;&#65039;",
        name_en: "Woman Playing Water Polo",
        name_ru: "Женщина, играющая в водное поло"
      },
      person_playing_handball: {
        code: "&#129342;",
        name_en: "Person Playing Handball",
        name_ru: "Человек, играющий в гандбол"
      },
      man_playing_handball: {
        code: "&#129342;&#8205;&#9794;&#65039;",
        name_en: "Man Playing Handball",
        name_ru: "Мужчина, играющий в гандбол"
      },
      woman_playing_handball: {
        code: "&#129342;&#8205;&#9792;&#65039;",
        name_en: "Woman Playing Handball",
        name_ru: "Женщина, играющая в гандбол"
      },
      person_juggling: {
        code: "&#129337;",
        name_en: "Person Juggling",
        name_ru: "Человек, жонглирующий"
      },
      man_juggling: {
        code: "&#129337;&#8205;&#9794;&#65039;",
        name_en: "Man Juggling",
        name_ru: "Мужчина, жонглирующий"
      },
      woman_juggling: {
        code: "&#129337;&#8205;&#9792;&#65039;",
        name_en: "Woman Juggling",
        name_ru: "Женщина, жонглирующая"
      },
      person_in_lotus_position: {
        code: "&#129496;",
        name_en: "Person in Lotus Position",
        name_ru: "Человек в позе лотоса"
      },
      man_in_lotus_position: {
        code: "&#129496;&#8205;&#9794;&#65039;",
        name_en: "Man in Lotus Position",
        name_ru: "Мужчина в позе лотоса"
      },
      woman_in_lotus_position: {
        code: "&#129496;&#8205;&#9792;&#65039;",
        name_en: "Woman in Lotus Position",
        name_ru: "Женщина в позе лотоса"
      },
      person_taking_bath: {
        code: "&#128704;",
        name_en: "Person Taking Bath",
        name_ru: "Человек, принимающий ванну"
      },
      person_in_bed: {
        code: "&#128716;",
        name_en: "Person in Bed",
        name_ru: "Человек в кровати"
      },
      women_holding_hands: {
        code: "&#128109;",
        name_en: "Two Women Holding Hands",
        name_ru: "Две женщины, держась за руки"
      },
      woman_and_man_holding_hands: {
        code: "&#128107;",
        name_en: "Woman and Man Holding Hands",
        name_ru: "Женщина и мужчина, держась за руки"
      },
      men_holding_hands: {
        code: "&#128108;",
        name_en: "Two Men Holding Hands",
        name_ru: "Двое мужчин, держась за руки"
      },
      kiss: {
        code: "&#128143;",
        name_en: "Kiss (Couple)",
        name_ru: "Поцелуй (пара)"
      },
      kiss_woman_man: {
        code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128139;&#8205;&#128104;",
        name_en: "Kiss Woman Man",
        name_ru: "Поцелуй (женщина и мужчина)"
      },
      kiss_man_man: {
        code: "&#128104;&#8205;&#10084;&#65039;&#8205;&#128139;&#8205;&#128104;",
        name_en: "Kiss Man Man",
        name_ru: "Поцелуй (мужчина и мужчина)"
      },
      kiss_woman_woman: {
        code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128139;&#8205;&#128105;",
        name_en: "Kiss Woman Woman",
        name_ru: "Поцелуй (женщина и женщина)"
      },
      couple_with_heart: {
        code: "&#128145;",
        name_en: "Couple with Heart",
        name_ru: "Пара с сердцем"
      },
      couple_with_heart_woman_man: {
        code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128104;",
        name_en: "Couple Woman Man",
        name_ru: "Пара (женщина и мужчина)"
      },
      couple_with_heart_man_man: {
        code: "&#128104;&#8205;&#10084;&#65039;&#8205;&#128104;",
        name_en: "Couple Man Man",
        name_ru: "Пара (мужчина и мужчина)"
      },
      couple_with_heart_woman_woman: {
        code: "&#128105;&#8205;&#10084;&#65039;&#8205;&#128105;",
        name_en: "Couple Woman Woman",
        name_ru: "Пара (женщина и женщина)"
      },
      family: {
        code: "&#128106;",
        name_en: "Family",
        name_ru: "Семья"
      },
      family_man_woman_boy: {
        code: "&#128104;&#8205;&#128105;&#8205;&#128102;",
        name_en: "Family (Man, Woman, Boy)",
        name_ru: "Семья (мужчина, женщина, мальчик)"
      },
      family_man_woman_girl: {
        code: "&#128104;&#8205;&#128105;&#8205;&#128103;",
        name_en: "Family (Man, Woman, Girl)",
        name_ru: "Семья (мужчина, женщина, девочка)"
      },
      family_man_woman_girl_boy: {
        code: "&#128104;&#8205;&#128105;&#8205;&#128103;&#8205;&#128102;",
        name_en: "Family (Man, Woman, Girl, Boy)",
        name_ru: "Семья (мужчина, женщина, девочка, мальчик)"
      },
      family_man_woman_boy_boy: {
        code: "&#128104;&#8205;&#128105;&#8205;&#128102;&#8205;&#128102;",
        name_en: "Family (Man, Woman, 2 Boys)",
        name_ru: "Семья (мужчина, женщина, двое мальчиков)"
      },
      family_man_woman_girl_girl: {
        code: "&#128104;&#8205;&#128105;&#8205;&#128103;&#8205;&#128103;",
        name_en: "Family (Man, Woman, 2 Girls)",
        name_ru: "Семья (мужчина, женщина, две девочки)"
      },
      family_man_man_boy: {
        code: "&#128104;&#8205;&#128104;&#8205;&#128102;",
        name_en: "Family (Man, Man, Boy)",
        name_ru: "Семья (два мужчины, мальчик)"
      },
      family_man_man_girl: {
        code: "&#128104;&#8205;&#128104;&#8205;&#128103;",
        name_en: "Family (Man, Man, Girl)",
        name_ru: "Семья (два мужчины, девочка)"
      },
      family_man_man_girl_boy: {
        code: "&#128104;&#8205;&#128104;&#8205;&#128103;&#8205;&#128102;",
        name_en: "Family (Man, Man, Girl, Boy)",
        name_ru: "Семья (два мужчины, девочка, мальчик)"
      },
      family_man_man_boy_boy: {
        code: "&#128104;&#8205;&#128104;&#8205;&#128102;&#8205;&#128102;",
        name_en: "Family (Man, Man, 2 Boys)",
        name_ru: "Семья (два мужчины, двое мальчиков)"
      },
      family_man_man_girl_girl: {
        code: "&#128104;&#8205;&#128104;&#8205;&#128103;&#8205;&#128103;",
        name_en: "Family (Man, Man, 2 Girls)",
        name_ru: "Семья (два мужчины, две девочки)"
      },
      family_woman_woman_boy: {
        code: "&#128105;&#8205;&#128105;&#8205;&#128102;",
        name_en: "Family (Woman, Woman, Boy)",
        name_ru: "Семья (две женщины, мальчик)"
      },
      family_woman_woman_girl: {
        code: "&#128105;&#8205;&#128105;&#8205;&#128103;",
        name_en: "Family (Woman, Woman, Girl)",
        name_ru: "Семья (две женщины, девочка)"
      },
      family_woman_woman_girl_boy: {
        code: "&#128105;&#8205;&#128105;&#8205;&#128103;&#8205;&#128102;",
        name_en: "Family (Woman, Woman, Girl, Boy)",
        name_ru: "Семья (две женщины, девочка, мальчик)"
      },
      family_woman_woman_boy_boy: {
        code: "&#128105;&#8205;&#128105;&#8205;&#128102;&#8205;&#128102;",
        name_en: "Family (Woman, Woman, 2 Boys)",
        name_ru: "Семья (две женщины, двое мальчиков)"
      },
      family_woman_woman_girl_girl: {
        code: "&#128105;&#8205;&#128105;&#8205;&#128103;&#8205;&#128103;",
        name_en: "Family (Woman, Woman, 2 Girls)",
        name_ru: "Семья (две женщины, две девочки)"
      },
      family_man_boy: {
        code: "&#128104;&#8205;&#128102;",
        name_en: "Family (Man, Boy)",
        name_ru: "Семья (мужчина, мальчик)"
      },
      family_man_boy_boy: {
        code: "&#128104;&#8205;&#128102;&#8205;&#128102;",
        name_en: "Family (Man, 2 Boys)",
        name_ru: "Семья (мужчина, двое мальчиков)"
      },
      family_man_girl: {
        code: "&#128104;&#8205;&#128103;",
        name_en: "Family (Man, Girl)",
        name_ru: "Семья (мужчина, девочка)"
      },
      family_man_girl_boy: {
        code: "&#128104;&#8205;&#128103;&#8205;&#128102;",
        name_en: "Family (Man, Girl, Boy)",
        name_ru: "Семья (мужчина, девочка, мальчик)"
      },
      family_man_girl_girl: {
        code: "&#128104;&#8205;&#128103;&#8205;&#128103;",
        name_en: "Family (Man, 2 Girls)",
        name_ru: "Семья (мужчина, две девочки)"
      },
      family_woman_boy: {
        code: "&#128105;&#8205;&#128102;",
        name_en: "Family (Woman, Boy)",
        name_ru: "Семья (женщина, мальчик)"
      },
      family_woman_boy_boy: {
        code: "&#128105;&#8205;&#128102;&#8205;&#128102;",
        name_en: "Family (Woman, 2 Boys)",
        name_ru: "Семья (женщина, двое мальчиков)"
      },
      family_woman_girl: {
        code: "&#128105;&#8205;&#128103;",
        name_en: "Family (Woman, Girl)",
        name_ru: "Семья (женщина, девочка)"
      },
      family_woman_girl_boy: {
        code: "&#128105;&#8205;&#128103;&#8205;&#128102;",
        name_en: "Family (Woman, Girl, Boy)",
        name_ru: "Семья (женщина, девочка, мальчик)"
      },
      family_woman_girl_girl: {
        code: "&#128105;&#8205;&#128103;&#8205;&#128103;",
        name_en: "Family (Woman, 2 Girls)",
        name_ru: "Семья (женщина, две девочки)"
      },
      speaking_head: {
        code: "&#128483;",
        name_en: "Speaking Head",
        name_ru: "Говорящая голова"
      },
      bust_in_silhouette: {
        code: "&#128100;",
        name_en: "Bust in Silhouette",
        name_ru: "Силуэт человека"
      },
      busts_in_silhouette: {
        code: "&#128101;",
        name_en: "Busts in Silhouette",
        name_ru: "Силуэты двух людей"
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
        name_ru: "Морда обезьяны"
      },
      monkey: {
        code: "&#128018;",
        name_en: "Monkey",
        name_ru: "Обезьяна"
      },
      gorilla: {
        code: "&#129421;",
        name_en: "Gorilla",
        name_ru: "Горилла"
      },
      dog_face: {
        code: "&#128054;",
        name_en: "Dog Face",
        name_ru: "Морда собаки"
      },
      dog: {
        code: "&#128021;",
        name_en: "Dog",
        name_ru: "Собака"
      },
      poodle: {
        code: "&#128041;",
        name_en: "Poodle",
        name_ru: "Пудель"
      },
      wolf: {
        code: "&#128058;",
        name_en: "Wolf",
        name_ru: "Волк"
      },
      fox_face: {
        code: "&#129418;",
        name_en: "Fox Face",
        name_ru: "Морда лисы"
      },
      raccoon: {
        code: "&#129437;",
        name_en: "Raccoon",
        name_ru: "Енот"
      },
      cat_face: {
        code: "&#128049;",
        name_en: "Cat Face",
        name_ru: "Морда кошки"
      },
      cat: {
        code: "&#128008;",
        name_en: "Cat",
        name_ru: "Кошка"
      },
      lion: {
        code: "&#129409;",
        name_en: "Lion",
        name_ru: "Лев"
      },
      tiger_face: {
        code: "&#128047;",
        name_en: "Tiger Face",
        name_ru: "Морда тигра"
      },
      tiger: {
        code: "&#128005;",
        name_en: "Tiger",
        name_ru: "Тигр"
      },
      leopard: {
        code: "&#128006;",
        name_en: "Leopard",
        name_ru: "Леопард"
      },
      horse_face: {
        code: "&#128052;",
        name_en: "Horse Face",
        name_ru: "Морда лошади"
      },
      horse: {
        code: "&#128014;",
        name_en: "Horse",
        name_ru: "Лошадь"
      },
      unicorn_face: {
        code: "&#129412;",
        name_en: "Unicorn Face",
        name_ru: "Морда единорога"
      },
      zebra: {
        code: "&#129427;",
        name_en: "Zebra",
        name_ru: "Зебра"
      },
      deer: {
        code: "&#129420;",
        name_en: "Deer",
        name_ru: "Олень"
      },
      cow_face: {
        code: "&#128046;",
        name_en: "Cow Face",
        name_ru: "Морда коровы"
      },
      ox: {
        code: "&#128002;",
        name_en: "Ox",
        name_ru: "Бык (вол)"
      },
      water_buffalo: {
        code: "&#128003;",
        name_en: "Water Buffalo",
        name_ru: "Водяной буйвол"
      },
      cow: {
        code: "&#128004;",
        name_en: "Cow",
        name_ru: "Корова"
      },
      pig_face: {
        code: "&#128055;",
        name_en: "Pig Face",
        name_ru: "Морда свиньи"
      },
      pig: {
        code: "&#128022;",
        name_en: "Pig",
        name_ru: "Свинья"
      },
      boar: {
        code: "&#128023;",
        name_en: "Boar",
        name_ru: "Кабан"
      },
      pig_nose: {
        code: "&#128061;",
        name_en: "Pig Nose",
        name_ru: "Пятачок (нос свиньи)"
      },
      ram: {
        code: "&#128015;",
        name_en: "Ram",
        name_ru: "Баран"
      },
      ewe: {
        code: "&#128017;",
        name_en: "Ewe",
        name_ru: "Овца"
      },
      goat: {
        code: "&#128016;",
        name_en: "Goat",
        name_ru: "Коза"
      },
      camel: {
        code: "&#128042;",
        name_en: "Camel",
        name_ru: "Одинокий верблюд"
      },
      two_hump_camel: {
        code: "&#128043;",
        name_en: "Two-Hump Camel",
        name_ru: "Двугорбый верблюд"
      },
      llama: {
        code: "&#129433;",
        name_en: "Llama",
        name_ru: "Лама"
      },
      giraffe: {
        code: "&#129426;",
        name_en: "Giraffe",
        name_ru: "Жираф"
      },
      elephant: {
        code: "&#128024;",
        name_en: "Elephant",
        name_ru: "Слон"
      },
      rhinoceros: {
        code: "&#129423;",
        name_en: "Rhinoceros",
        name_ru: "Носорог"
      },
      hippopotamus: {
        code: "&#129435;",
        name_en: "Hippopotamus",
        name_ru: "Бегемот"
      },
      mouse_face: {
        code: "&#128045;",
        name_en: "Mouse Face",
        name_ru: "Морда мыши"
      },
      mouse: {
        code: "&#128001;",
        name_en: "Mouse",
        name_ru: "Мышь"
      },
      rat: {
        code: "&#128000;",
        name_en: "Rat",
        name_ru: "Крыса"
      },
      hamster_face: {
        code: "&#128057;",
        name_en: "Hamster Face",
        name_ru: "Морда хомячка"
      },
      rabbit_face: {
        code: "&#128048;",
        name_en: "Rabbit Face",
        name_ru: "Морда кролика"
      },
      rabbit: {
        code: "&#128007;",
        name_en: "Rabbit",
        name_ru: "Кролик (заяц)"
      },
      chipmunk: {
        code: "&#128063;",
        name_en: "Chipmunk",
        name_ru: "Бурундук"
      },
      hedgehog: {
        code: "&#129428;",
        name_en: "Hedgehog",
        name_ru: "Ёж"
      },
      bat: {
        code: "&#129415;",
        name_en: "Bat",
        name_ru: "Летучая мышь"
      },
      bear_face: {
        code: "&#128059;",
        name_en: "Bear Face",
        name_ru: "Морда медведя"
      },
      koala: {
        code: "&#128040;",
        name_en: "Koala",
        name_ru: "Коала"
      },
      panda_face: {
        code: "&#128060;",
        name_en: "Panda Face",
        name_ru: "Морда панды"
      },
      kangaroo: {
        code: "&#129432;",
        name_en: "Kangaroo",
        name_ru: "Кенгуру"
      },
      badger: {
        code: "&#129441;",
        name_en: "Badger",
        name_ru: "Барсук"
      },
      paw_prints: {
        code: "&#128062;",
        name_en: "Paw Prints",
        name_ru: "Следы лап"
      },
      turkey: {
        code: "&#129411;",
        name_en: "Turkey",
        name_ru: "Индюк"
      },
      chicken: {
        code: "&#128020;",
        name_en: "Chicken",
        name_ru: "Курица"
      },
      rooster: {
        code: "&#128019;",
        name_en: "Rooster",
        name_ru: "Петух"
      },
      hatching_chick: {
        code: "&#128035;",
        name_en: "Hatching Chick",
        name_ru: "Вылупляющийся цыплёнок"
      },
      baby_chick: {
        code: "&#128036;",
        name_en: "Baby Chick",
        name_ru: "Маленький цыплёнок"
      },
      front_facing_baby_chick: {
        code: "&#128037;",
        name_en: "Front-Facing Baby Chick",
        name_ru: "Цыплёнок (лицом вперёд)"
      },
      bird: {
        code: "&#128038;",
        name_en: "Bird",
        name_ru: "Птица"
      },
      penguin: {
        code: "&#128039;",
        name_en: "Penguin",
        name_ru: "Пингвин"
      },
      dove: {
        code: "&#128330;",
        name_en: "Dove",
        name_ru: "Голубь"
      },
      eagle: {
        code: "&#129413;",
        name_en: "Eagle",
        name_ru: "Орел"
      },
      duck: {
        code: "&#129414;",
        name_en: "Duck",
        name_ru: "Утка"
      },
      swan: {
        code: "&#129442;",
        name_en: "Swan",
        name_ru: "Лебедь"
      },
      owl: {
        code: "&#129417;",
        name_en: "Owl",
        name_ru: "Сова"
      },
      peacock: {
        code: "&#129434;",
        name_en: "Peacock",
        name_ru: "Павлин"
      },
      parrot: {
        code: "&#129436;",
        name_en: "Parrot",
        name_ru: "Попугай"
      },
      frog_face: {
        code: "&#128056;",
        name_en: "Frog Face",
        name_ru: "Морда лягушки"
      },
      crocodile: {
        code: "&#128010;",
        name_en: "Crocodile",
        name_ru: "Крокодил"
      },
      turtle: {
        code: "&#128034;",
        name_en: "Turtle",
        name_ru: "Черепаха"
      },
      lizard: {
        code: "&#129422;",
        name_en: "Lizard",
        name_ru: "Ящерица"
      },
      snake: {
        code: "&#128013;",
        name_en: "Snake",
        name_ru: "Змея"
      },
      dragon_face: {
        code: "&#128050;",
        name_en: "Dragon Face",
        name_ru: "Морда дракона"
      },
      dragon: {
        code: "&#128009;",
        name_en: "Dragon",
        name_ru: "Дракон"
      },
      sauropod: {
        code: "&#129429;",
        name_en: "Sauropod",
        name_ru: "Сауропод (дино)"
      },
      t_rex: {
        code: "&#129430;",
        name_en: "T-Rex",
        name_ru: "Тираннозавр"
      },
      spouting_whale: {
        code: "&#128051;",
        name_en: "Spouting Whale",
        name_ru: "Кит (бьющий фонтаном)"
      },
      whale: {
        code: "&#128011;",
        name_en: "Whale",
        name_ru: "Кит"
      },
      dolphin: {
        code: "&#128044;",
        name_en: "Dolphin",
        name_ru: "Дельфин"
      },
      fish: {
        code: "&#128031;",
        name_en: "Fish",
        name_ru: "Рыба"
      },
      tropical_fish: {
        code: "&#128032;",
        name_en: "Tropical Fish",
        name_ru: "Тропическая рыба"
      },
      blowfish: {
        code: "&#128033;",
        name_en: "Blowfish",
        name_ru: "Рыба‑ёж"
      },
      shark: {
        code: "&#129416;",
        name_en: "Shark",
        name_ru: "Акула"
      },
      octopus: {
        code: "&#128025;",
        name_en: "Octopus",
        name_ru: "Осьминог"
      },
      spiral_shell: {
        code: "&#128026;",
        name_en: "Spiral Shell",
        name_ru: "Раковина (ракушка)"
      },
      snail: {
        code: "&#128012;",
        name_en: "Snail",
        name_ru: "Улитка"
      },
      butterfly: {
        code: "&#129419;",
        name_en: "Butterfly",
        name_ru: "Бабочка"
      },
      bug: {
        code: "&#128027;",
        name_en: "Bug",
        name_ru: "Клоп (жук)"
      },
      ant: {
        code: "&#128028;",
        name_en: "Ant",
        name_ru: "Муравей"
      },
      honeybee: {
        code: "&#128029;",
        name_en: "Honeybee",
        name_ru: "Пчела"
      },
      lady_beetle: {
        code: "&#128030;",
        name_en: "Lady Beetle",
        name_ru: "Божья коровка"
      },
      cricket: {
        code: "&#129431;",
        name_en: "Cricket",
        name_ru: "Сверчок"
      },
      spider: {
        code: "&#128375;",
        name_en: "Spider",
        name_ru: "Паук"
      },
      spider_web: {
        code: "&#128376;",
        name_en: "Spider Web",
        name_ru: "Паутина"
      },
      scorpion: {
        code: "&#129410;",
        name_en: "Scorpion",
        name_ru: "Скорпион"
      },
      mosquito: {
        code: "&#129439;",
        name_en: "Mosquito",
        name_ru: "Комар"
      },
      microbe: {
        code: "&#129440;",
        name_en: "Microbe",
        name_ru: "Микроб (бактерия/вирус)"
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
        name_ru: "Букет"
      },
      cherry_blossom: {
        code: "&#127800;",
        name_en: "Cherry Blossom",
        name_ru: "Сакура"
      },
      white_flower: {
        code: "&#128174;",
        name_en: "White Flower",
        name_ru: "Белый цветок (символ одобрения)"
      },
      rosette: {
        code: "&#127989;",
        name_en: "Rosette",
        name_ru: "Розетка (эмблема)"
      },
      rose: {
        code: "&#127801;",
        name_en: "Rose",
        name_ru: "Роза"
      },
      wilted_flower: {
        code: "&#129344;",
        name_en: "Wilted Flower",
        name_ru: "Завядший цветок"
      },
      hibiscus: {
        code: "&#127802;",
        name_en: "Hibiscus",
        name_ru: "Гибискус"
      },
      sunflower: {
        code: "&#127803;",
        name_en: "Sunflower",
        name_ru: "Подсолнух"
      },
      blossom: {
        code: "&#127804;",
        name_en: "Blossom",
        name_ru: "Цветение (цветок)"
      },
      tulip: {
        code: "&#127799;",
        name_en: "Tulip",
        name_ru: "Тюльпан"
      },
      seedling: {
        code: "&#127793;",
        name_en: "Seedling",
        name_ru: "Росток"
      },
      evergreen_tree: {
        code: "&#127794;",
        name_en: "Evergreen Tree",
        name_ru: "Хвойное дерево"
      },
      deciduous_tree: {
        code: "&#127795;",
        name_en: "Deciduous Tree",
        name_ru: "Лиственное дерево"
      },
      palm_tree: {
        code: "&#127796;",
        name_en: "Palm Tree",
        name_ru: "Пальма"
      },
      cactus: {
        code: "&#127797;",
        name_en: "Cactus",
        name_ru: "Кактус"
      },
      sheaf_of_rice: {
        code: "&#127806;",
        name_en: "Sheaf of Rice",
        name_ru: "Сноп риса"
      },
      herb: {
        code: "&#127807;",
        name_en: "Herb",
        name_ru: "Трава (пряная)"
      },
      shamrock: {
        code: "&#9752;",
        name_en: "Shamrock",
        name_ru: "Трилистник"
      },
      four_leaf_clover: {
        code: "&#127808;",
        name_en: "Four Leaf Clover",
        name_ru: "Четырёхлистный клевер"
      },
      maple_leaf: {
        code: "&#127809;",
        name_en: "Maple Leaf",
        name_ru: "Кленовый лист"
      },
      fallen_leaf: {
        code: "&#127810;",
        name_en: "Fallen Leaf",
        name_ru: "Опавший лист"
      },
      leaf_fluttering_in_wind: {
        code: "&#127811;",
        name_en: "Leaf Fluttering in Wind",
        name_ru: "Лист, летящий по ветру"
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
        name_ru: "Виноград"
      },
      melon: {
        code: "&#127816;",
        name_en: "Melon",
        name_ru: "Дыня"
      },
      watermelon: {
        code: "&#127817;",
        name_en: "Watermelon",
        name_ru: "Арбуз"
      },
      tangerine: {
        code: "&#127818;",
        name_en: "Tangerine",
        name_ru: "Мандарин"
      },
      lemon: {
        code: "&#127819;",
        name_en: "Lemon",
        name_ru: "Лимон"
      },
      banana: {
        code: "&#127820;",
        name_en: "Banana",
        name_ru: "Банан"
      },
      pineapple: {
        code: "&#127821;",
        name_en: "Pineapple",
        name_ru: "Ананас"
      },
      mango: {
        code: "&#129389;",
        name_en: "Mango",
        name_ru: "Манго"
      },
      red_apple: {
        code: "&#127822;",
        name_en: "Red Apple",
        name_ru: "Красное яблоко"
      },
      green_apple: {
        code: "&#127823;",
        name_en: "Green Apple",
        name_ru: "Зелёное яблоко"
      },
      pear: {
        code: "&#127824;",
        name_en: "Pear",
        name_ru: "Груша"
      },
      peach: {
        code: "&#127825;",
        name_en: "Peach",
        name_ru: "Персик"
      },
      cherries: {
        code: "&#127826;",
        name_en: "Cherries",
        name_ru: "Вишня"
      },
      strawberry: {
        code: "&#127827;",
        name_en: "Strawberry",
        name_ru: "Клубника"
      },
      kiwi_fruit: {
        code: "&#129373;",
        name_en: "Kiwi Fruit",
        name_ru: "Киви"
      },
      tomato: {
        code: "&#127813;",
        name_en: "Tomato",
        name_ru: "Помидор"
      },
      coconut: {
        code: "&#129381;",
        name_en: "Coconut",
        name_ru: "Кокос"
      },
      avocado: {
        code: "&#129361;",
        name_en: "Avocado",
        name_ru: "Авокадо"
      },
      eggplant: {
        code: "&#127814;",
        name_en: "Eggplant",
        name_ru: "Баклажан"
      },
      potato: {
        code: "&#129364;",
        name_en: "Potato",
        name_ru: "Картофель"
      },
      carrot: {
        code: "&#129365;",
        name_en: "Carrot",
        name_ru: "Морковь"
      },
      ear_of_corn: {
        code: "&#127805;",
        name_en: "Ear of Corn",
        name_ru: "Кукуруза"
      },
      hot_pepper: {
        code: "&#127798;",
        name_en: "Hot Pepper",
        name_ru: "Острый перец"
      },
      cucumber: {
        code: "&#129362;",
        name_en: "Cucumber",
        name_ru: "Огурец"
      },
      leafy_green: {
        code: "&#129388;",
        name_en: "Leafy Green",
        name_ru: "Листовая зелень"
      },
      broccoli: {
        code: "&#129382;",
        name_en: "Broccoli",
        name_ru: "Брокколи"
      },
      mushroom: {
        code: "&#127812;",
        name_en: "Mushroom",
        name_ru: "Гриб"
      },
      peanuts: {
        code: "&#129372;",
        name_en: "Peanuts",
        name_ru: "Арахис"
      },
      chestnut: {
        code: "&#127792;",
        name_en: "Chestnut",
        name_ru: "Каштан"
      },
      bread: {
        code: "&#127838;",
        name_en: "Bread",
        name_ru: "Хлеб"
      },
      croissant: {
        code: "&#129360;",
        name_en: "Croissant",
        name_ru: "Круассан"
      },
      baguette_bread: {
        code: "&#129366;",
        name_en: "Baguette Bread",
        name_ru: "Багет"
      },
      pretzel: {
        code: "&#129384;",
        name_en: "Pretzel",
        name_ru: "Крендель"
      },
      bagel: {
        code: "&#129391;",
        name_en: "Bagel",
        name_ru: "Бублик"
      },
      pancakes: {
        code: "&#129374;",
        name_en: "Pancakes",
        name_ru: "Блины"
      },
      cheese_wedge: {
        code: "&#129472;",
        name_en: "Cheese Wedge",
        name_ru: "Кусок сыра"
      },
      meat_on_bone: {
        code: "&#127830;",
        name_en: "Meat on Bone",
        name_ru: "Мясо на кости"
      },
      poultry_leg: {
        code: "&#127831;",
        name_en: "Poultry Leg",
        name_ru: "Куриная ножка"
      },
      cut_of_meat: {
        code: "&#129385;",
        name_en: "Cut of Meat",
        name_ru: "Стейк"
      },
      bacon: {
        code: "&#129363;",
        name_en: "Bacon",
        name_ru: "Бекон"
      },
      hamburger: {
        code: "&#127828;",
        name_en: "Hamburger",
        name_ru: "Гамбургер"
      },
      french_fries: {
        code: "&#127839;",
        name_en: "French Fries",
        name_ru: "Картофель фри"
      },
      pizza: {
        code: "&#127829;",
        name_en: "Pizza",
        name_ru: "Пицца"
      },
      hotdog: {
        code: "&#127789;",
        name_en: "Hot Dog",
        name_ru: "Хот-дог"
      },
      sandwich: {
        code: "&#129386;",
        name_en: "Sandwich",
        name_ru: "Сэндвич"
      },
      taco: {
        code: "&#127790;",
        name_en: "Taco",
        name_ru: "Тако"
      },
      burrito: {
        code: "&#127791;",
        name_en: "Burrito",
        name_ru: "Буррито"
      },
      stuffed_flatbread: {
        code: "&#129369;",
        name_en: "Stuffed Flatbread",
        name_ru: "Лепёшка с начинкой"
      },
      egg: {
        code: "&#129370;",
        name_en: "Egg",
        name_ru: "Яйцо"
      },
      cooking: {
        code: "&#127859;",
        name_en: "Cooking",
        name_ru: "Готовка (сковорода)"
      },
      shallow_pan_of_food: {
        code: "&#129368;",
        name_en: "Shallow Pan of Food",
        name_ru: "Паэлья / блюдо на сковороде"
      },
      pot_of_food: {
        code: "&#127858;",
        name_en: "Pot of Food",
        name_ru: "Кастрюля (еда)"
      },
      bowl_with_spoon: {
        code: "&#129379;",
        name_en: "Bowl with Spoon",
        name_ru: "Миска с ложкой"
      },
      green_salad: {
        code: "&#129367;",
        name_en: "Green Salad",
        name_ru: "Салат"
      },
      popcorn: {
        code: "&#127871;",
        name_en: "Popcorn",
        name_ru: "Попкорн"
      },
      salt: {
        code: "&#129474;",
        name_en: "Salt",
        name_ru: "Соль"
      },
      canned_food: {
        code: "&#129387;",
        name_en: "Canned Food",
        name_ru: "Консервы"
      },
      bento_box: {
        code: "&#127857;",
        name_en: "Bento Box",
        name_ru: "Бэнто"
      },
      rice_cracker: {
        code: "&#127832;",
        name_en: "Rice Cracker",
        name_ru: "Рисовый крекер"
      },
      rice_ball: {
        code: "&#127833;",
        name_en: "Rice Ball",
        name_ru: "Онигири (рисовый шарик)"
      },
      cooked_rice: {
        code: "&#127834;",
        name_en: "Cooked Rice",
        name_ru: "Варёный рис"
      },
      curry_rice: {
        code: "&#127835;",
        name_en: "Curry Rice",
        name_ru: "Рис с карри"
      },
      steaming_bowl: {
        code: "&#127836;",
        name_en: "Steaming Bowl",
        name_ru: "Миска лапши (пар)"
      },
      spaghetti: {
        code: "&#127837;",
        name_en: "Spaghetti",
        name_ru: "Спагетти"
      },
      roasted_sweet_potato: {
        code: "&#127840;",
        name_en: "Roasted Sweet Potato",
        name_ru: "Запечённый батат"
      },
      oden: {
        code: "&#127842;",
        name_en: "Oden",
        name_ru: "Оден (японский суп)"
      },
      sushi: {
        code: "&#127843;",
        name_en: "Sushi",
        name_ru: "Суши"
      },
      fried_shrimp: {
        code: "&#127844;",
        name_en: "Fried Shrimp",
        name_ru: "Жареная креветка"
      },
      fish_cake_with_swirl: {
        code: "&#127845;",
        name_en: "Fish Cake with Swirl",
        name_ru: "Рыбная котлета с завитком (наруто)"
      },
      moon_cake: {
        code: "&#129390;",
        name_en: "Moon Cake",
        name_ru: "Лунный пряник"
      },
      dango: {
        code: "&#127841;",
        name_en: "Dango",
        name_ru: "Данго (шарики из рисовой муки)"
      },
      dumpling: {
        code: "&#129375;",
        name_en: "Dumpling",
        name_ru: "Пельмени / вареники"
      },
      fortune_cookie: {
        code: "&#129376;",
        name_en: "Fortune Cookie",
        name_ru: "Печенье с предсказанием"
      },
      takeout_box: {
        code: "&#129377;",
        name_en: "Takeout Box",
        name_ru: "Коробочка навынос"
      },
      crab: {
        code: "&#129408;",
        name_en: "Crab",
        name_ru: "Краб"
      },
      lobster: {
        code: "&#129438;",
        name_en: "Lobster",
        name_ru: "Лобстер"
      },
      shrimp: {
        code: "&#129424;",
        name_en: "Shrimp",
        name_ru: "Креветка"
      },
      squid: {
        code: "&#129425;",
        name_en: "Squid",
        name_ru: "Кальмар"
      },
      soft_ice_cream: {
        code: "&#127846;",
        name_en: "Soft Ice Cream",
        name_ru: "Мягкое мороженое"
      },
      shaved_ice: {
        code: "&#127847;",
        name_en: "Shaved Ice",
        name_ru: "Лёд (мелко тёртый)"
      },
      ice_cream: {
        code: "&#127848;",
        name_en: "Ice Cream",
        name_ru: "Мороженое"
      },
      doughnut: {
        code: "&#127849;",
        name_en: "Doughnut",
        name_ru: "Пончик"
      },
      cookie: {
        code: "&#127850;",
        name_en: "Cookie",
        name_ru: "Печенье"
      },
      birthday_cake: {
        code: "&#127874;",
        name_en: "Birthday Cake",
        name_ru: "Именинный торт"
      },
      shortcake: {
        code: "&#127856;",
        name_en: "Shortcake",
        name_ru: "Шорткейк / пирожное"
      },
      cupcake: {
        code: "&#129473;",
        name_en: "Cupcake",
        name_ru: "Капкейк"
      },
      pie: {
        code: "&#129383;",
        name_en: "Pie",
        name_ru: "Пирог"
      },
      chocolate_bar: {
        code: "&#127851;",
        name_en: "Chocolate Bar",
        name_ru: "Шоколадка"
      },
      candy: {
        code: "&#127852;",
        name_en: "Candy",
        name_ru: "Конфета"
      },
      lollipop: {
        code: "&#127853;",
        name_en: "Lollipop",
        name_ru: "Леденец"
      },
      custard: {
        code: "&#127854;",
        name_en: "Custard",
        name_ru: "Пудинг / заварной крем"
      },
      honey_pot: {
        code: "&#127855;",
        name_en: "Honey Pot",
        name_ru: "Горшочек мёда"
      },
      baby_bottle: {
        code: "&#127868;",
        name_en: "Baby Bottle",
        name_ru: "Детская бутылочка"
      },
      glass_of_milk: {
        code: "&#129371;",
        name_en: "Glass of Milk",
        name_ru: "Стакан молока"
      },
      hot_beverage: {
        code: "&#9749;",
        name_en: "Hot Beverage",
        name_ru: "Горячий напиток (чай/кофе)"
      },
      teacup_without_handle: {
        code: "&#127861;",
        name_en: "Teacup Without Handle",
        name_ru: "Чайная чашка без ручки"
      },
      sake: {
        code: "&#127862;",
        name_en: "Sake",
        name_ru: "Саке"
      },
      bottle_with_popping_cork: {
        code: "&#127870;",
        name_en: "Bottle with Popping Cork",
        name_ru: "Бутылка шампанского (хлопок)"
      },
      wine_glass: {
        code: "&#127863;",
        name_en: "Wine Glass",
        name_ru: "Бокал вина"
      },
      cocktail_glass: {
        code: "&#127864;",
        name_en: "Cocktail Glass",
        name_ru: "Бокал для коктейлей"
      },
      tropical_drink: {
        code: "&#127865;",
        name_en: "Tropical Drink",
        name_ru: "Тропический коктейль"
      },
      beer_mug: {
        code: "&#127866;",
        name_en: "Beer Mug",
        name_ru: "Кружка пива"
      },
      clinking_beer_mugs: {
        code: "&#127867;",
        name_en: "Clinking Beer Mugs",
        name_ru: "Чокающиеся кружки пива"
      },
      clinking_glasses: {
        code: "&#129346;",
        name_en: "Clinking Glasses",
        name_ru: "Чокающиеся бокалы"
      },
      tumbler_glass: {
        code: "&#129347;",
        name_en: "Tumbler Glass",
        name_ru: "Стакан (виски)"
      },
      cup_with_straw: {
        code: "&#129380;",
        name_en: "Cup with Straw",
        name_ru: "Стакан с трубочкой"
      },
      chopsticks: {
        code: "&#129378;",
        name_en: "Chopsticks",
        name_ru: "Палочки для еды"
      },
      fork_and_knife_with_plate: {
        code: "&#127869;",
        name_en: "Fork and Knife with Plate",
        name_ru: "Тарелка с вилкой и ножом"
      },
      fork_and_knife: {
        code: "&#127860;",
        name_en: "Fork and Knife",
        name_ru: "Вилка и нож"
      },
      spoon: {
        code: "&#129348;",
        name_en: "Spoon",
        name_ru: "Ложка"
      },
      kitchen_knife: {
        code: "&#128298;",
        name_en: "Kitchen Knife",
        name_ru: "Кухонный нож"
      },
      amphora: {
        code: "&#127994;",
        name_en: "Amphora",
        name_ru: "Амфора"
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
        name_ru: "Земля, видна Европа и Африка"
      },
      earth_americas: {
        code: "&#127758;",
        name_en: "Globe Showing Americas",
        name_ru: "Земля, видны Америки"
      },
      earth_asia: {
        code: "&#127759;",
        name_en: "Globe Showing Asia-Australia",
        name_ru: "Земля, видны Азия и Австралия"
      },
      globe_with_meridians: {
        code: "&#127760;",
        name_en: "Globe with Meridians",
        name_ru: "Глобус с меридианами"
      },
      world_map: {
        code: "&#128506;",
        name_en: "World Map",
        name_ru: "Карта мира"
      },
      map_of_japan: {
        code: "&#128510;",
        name_en: "Map of Japan",
        name_ru: "Карта Японии"
      },
      compass: {
        code: "&#129517;",
        name_en: "Compass",
        name_ru: "Компас"
      },
      snow_capped_mountain: {
        code: "&#127956;",
        name_en: "Snow-Capped Mountain",
        name_ru: "Гора со снегом на вершине"
      },
      mountain: {
        code: "&#9968;",
        name_en: "Mountain",
        name_ru: "Гора"
      },
      volcano: {
        code: "&#127755;",
        name_en: "Volcano",
        name_ru: "Вулкан"
      },
      mount_fuji: {
        code: "&#128507;",
        name_en: "Mount Fuji",
        name_ru: "Гора Фудзи"
      },
      camping: {
        code: "&#127957;",
        name_en: "Camping",
        name_ru: "Кемпинг"
      },
      beach_with_umbrella: {
        code: "&#127958;",
        name_en: "Beach with Umbrella",
        name_ru: "Пляж с зонтиком"
      },
      desert: {
        code: "&#127964;",
        name_en: "Desert",
        name_ru: "Пустыня"
      },
      desert_island: {
        code: "&#127965;",
        name_en: "Desert Island",
        name_ru: "Необитаемый остров"
      },
      national_park: {
        code: "&#127966;",
        name_en: "National Park",
        name_ru: "Национальный парк"
      },
      stadium: {
        code: "&#127967;",
        name_en: "Stadium",
        name_ru: "Стадион"
      },
      classical_building: {
        code: "&#127963;",
        name_en: "Classical Building",
        name_ru: "Классическое здание"
      },
      building_construction: {
        code: "&#127959;",
        name_en: "Building Construction",
        name_ru: "Строящееся здание"
      },
      brick: {
        code: "&#129521;",
        name_en: "Brick",
        name_ru: "Кирпич"
      },
      houses: {
        code: "&#127960;",
        name_en: "Houses",
        name_ru: "Ряд домов"
      },
      derelict_house: {
        code: "&#127962;",
        name_en: "Derelict House",
        name_ru: "Заброшенный дом"
      },
      house: {
        code: "&#127968;",
        name_en: "House",
        name_ru: "Дом"
      },
      house_with_garden: {
        code: "&#127969;",
        name_en: "House with Garden",
        name_ru: "Дом с садом"
      },
      office_building: {
        code: "&#127970;",
        name_en: "Office Building",
        name_ru: "Офисное здание"
      },
      japanese_post_office: {
        code: "&#127971;",
        name_en: "Japanese Post Office",
        name_ru: "Японское почтовое отделение"
      },
      post_office: {
        code: "&#127972;",
        name_en: "Post Office",
        name_ru: "Почта"
      },
      hospital: {
        code: "&#127973;",
        name_en: "Hospital",
        name_ru: "Больница"
      },
      bank: {
        code: "&#127974;",
        name_en: "Bank",
        name_ru: "Банк"
      },
      hotel: {
        code: "&#127976;",
        name_en: "Hotel",
        name_ru: "Отель"
      },
      love_hotel: {
        code: "&#127977;",
        name_en: "Love Hotel",
        name_ru: "Отель для влюблённых"
      },
      convenience_store: {
        code: "&#127978;",
        name_en: "Convenience Store",
        name_ru: "Магазинчик (24 часа)"
      },
      school: {
        code: "&#127979;",
        name_en: "School",
        name_ru: "Школа"
      },
      department_store: {
        code: "&#127980;",
        name_en: "Department Store",
        name_ru: "Торговый центр"
      },
      factory: {
        code: "&#127981;",
        name_en: "Factory",
        name_ru: "Фабрика (завод)"
      },
      japanese_castle: {
        code: "&#127983;",
        name_en: "Japanese Castle",
        name_ru: "Японский замок"
      },
      castle: {
        code: "&#127984;",
        name_en: "Castle",
        name_ru: "Замок"
      },
      wedding: {
        code: "&#128146;",
        name_en: "Wedding",
        name_ru: "Свадьба (часовня)"
      },
      tokyo_tower: {
        code: "&#128508;",
        name_en: "Tokyo Tower",
        name_ru: "Токийская башня"
      },
      statue_of_liberty: {
        code: "&#128509;",
        name_en: "Statue of Liberty",
        name_ru: "Статуя Свободы"
      },
      church: {
        code: "&#9962;",
        name_en: "Church",
        name_ru: "Церковь"
      },
      mosque: {
        code: "&#128332;",
        name_en: "Mosque",
        name_ru: "Мечеть"
      },
      synagogue: {
        code: "&#128333;",
        name_en: "Synagogue",
        name_ru: "Синагога"
      },
      shinto_shrine: {
        code: "&#9961;",
        name_en: "Shinto Shrine",
        name_ru: "Синтоистский храм (тории)"
      },
      kaaba: {
        code: "&#128331;",
        name_en: "Kaaba",
        name_ru: "Кааба (Мекка)"
      },
      fountain: {
        code: "&#9970;",
        name_en: "Fountain",
        name_ru: "Фонтан"
      },
      tent: {
        code: "&#9978;",
        name_en: "Tent",
        name_ru: "Палатка"
      },
      foggy: {
        code: "&#127745;",
        name_en: "Foggy",
        name_ru: "Туман"
      },
      night_with_stars: {
        code: "&#127747;",
        name_en: "Night with Stars",
        name_ru: "Ночь со звёздами"
      },
      cityscape: {
        code: "&#127961;",
        name_en: "Cityscape",
        name_ru: "Городской пейзаж"
      },
      sunrise_over_mountains: {
        code: "&#127748;",
        name_en: "Sunrise Over Mountains",
        name_ru: "Восход солнца над горами"
      },
      sunrise: {
        code: "&#127749;",
        name_en: "Sunrise",
        name_ru: "Восход солнца"
      },
      city_sunset: {
        code: "&#127750;",
        name_en: "City Sunset",
        name_ru: "Закат в городе"
      },
      city_sunrise: {
        code: "&#127751;",
        name_en: "City Sunrise",
        name_ru: "Рассвет в городе"
      },
      bridge_at_night: {
        code: "&#127753;",
        name_en: "Bridge at Night",
        name_ru: "Мост ночью"
      },
      hot_springs: {
        code: "&#9832;",
        name_en: "Hot Springs",
        name_ru: "Горячие источники"
      },
      milky_way: {
        code: "&#127756;",
        name_en: "Milky Way",
        name_ru: "Млечный Путь"
      },
      carousel_horse: {
        code: "&#127904;",
        name_en: "Carousel Horse",
        name_ru: "Карусельная лошадка"
      },
      ferris_wheel: {
        code: "&#127905;",
        name_en: "Ferris Wheel",
        name_ru: "Колесо обозрения"
      },
      roller_coaster: {
        code: "&#127906;",
        name_en: "Roller Coaster",
        name_ru: "Американские горки"
      },
      barber_pole: {
        code: "&#128136;",
        name_en: "Barber Pole",
        name_ru: "Парикмахерский столб"
      },
      circus_tent: {
        code: "&#127914;",
        name_en: "Circus Tent",
        name_ru: "Цирковой шатёр"
      },
      locomotive: {
        code: "&#128642;",
        name_en: "Locomotive",
        name_ru: "Паровоз"
      },
      railway_car: {
        code: "&#128643;",
        name_en: "Railway Car",
        name_ru: "Вагон"
      },
      high_speed_train: {
        code: "&#128644;",
        name_en: "High-Speed Train",
        name_ru: "Скоростной поезд"
      },
      bullet_train: {
        code: "&#128645;",
        name_en: "Bullet Train",
        name_ru: "Поезд-пуля (Синкансэн)"
      },
      train: {
        code: "&#128646;",
        name_en: "Train",
        name_ru: "Поезд (электричка)"
      },
      metro: {
        code: "&#128647;",
        name_en: "Metro",
        name_ru: "Метро"
      },
      light_rail: {
        code: "&#128648;",
        name_en: "Light Rail",
        name_ru: "Лёгкое метро / скоростной трамвай"
      },
      station: {
        code: "&#128649;",
        name_en: "Station",
        name_ru: "Станция"
      },
      tram: {
        code: "&#128650;",
        name_en: "Tram",
        name_ru: "Трамвай"
      },
      monorail: {
        code: "&#128669;",
        name_en: "Monorail",
        name_ru: "Монорельс"
      },
      mountain_railway: {
        code: "&#128670;",
        name_en: "Mountain Railway",
        name_ru: "Горная железная дорога"
      },
      tram_car: {
        code: "&#128651;",
        name_en: "Tram Car",
        name_ru: "Вагон трамвая"
      },
      bus: {
        code: "&#128652;",
        name_en: "Bus",
        name_ru: "Автобус"
      },
      oncoming_bus: {
        code: "&#128653;",
        name_en: "Oncoming Bus",
        name_ru: "Автобус (вид спереди)"
      },
      trolleybus: {
        code: "&#128654;",
        name_en: "Trolleybus",
        name_ru: "Троллейбус"
      },
      minibus: {
        code: "&#128656;",
        name_en: "Minibus",
        name_ru: "Микроавтобус"
      },
      ambulance: {
        code: "&#128657;",
        name_en: "Ambulance",
        name_ru: "Скорая помощь"
      },
      fire_engine: {
        code: "&#128658;",
        name_en: "Fire Engine",
        name_ru: "Пожарная машина"
      },
      police_car: {
        code: "&#128659;",
        name_en: "Police Car",
        name_ru: "Полицейская машина"
      },
      oncoming_police_car: {
        code: "&#128660;",
        name_en: "Oncoming Police Car",
        name_ru: "Полицейская машина (спереди)"
      },
      taxi: {
        code: "&#128661;",
        name_en: "Taxi",
        name_ru: "Такси"
      },
      oncoming_taxi: {
        code: "&#128662;",
        name_en: "Oncoming Taxi",
        name_ru: "Такси (спереди)"
      },
      car: {
        code: "&#128663;",
        name_en: "Automobile",
        name_ru: "Легковой автомобиль"
      },
      oncoming_automobile: {
        code: "&#128664;",
        name_en: "Oncoming Automobile",
        name_ru: "Автомобиль (спереди)"
      },
      sport_utility_vehicle: {
        code: "&#128665;",
        name_en: "Sport Utility Vehicle",
        name_ru: "Внедорожник (SUV)"
      },
      delivery_truck: {
        code: "&#128666;",
        name_en: "Delivery Truck",
        name_ru: "Грузовичок (доставка)"
      },
      articulated_lorry: {
        code: "&#128667;",
        name_en: "Articulated Lorry",
        name_ru: "Фура / грузовик"
      },
      tractor: {
        code: "&#128668;",
        name_en: "Tractor",
        name_ru: "Трактор"
      },
      racing_car: {
        code: "&#127950;",
        name_en: "Racing Car",
        name_ru: "Гоночная машина (формула)"
      },
      motorcycle: {
        code: "&#127949;",
        name_en: "Motorcycle",
        name_ru: "Мотоцикл"
      },
      motor_scooter: {
        code: "&#128757;",
        name_en: "Motor Scooter",
        name_ru: "Скутер"
      },
      bicycle: {
        code: "&#128690;",
        name_en: "Bicycle",
        name_ru: "Велосипед"
      },
      kick_scooter: {
        code: "&#128756;",
        name_en: "Kick Scooter",
        name_ru: "Самокат"
      },
      skateboard: {
        code: "&#128761;",
        name_en: "Skateboard",
        name_ru: "Скейтборд"
      },
      bus_stop: {
        code: "&#128655;",
        name_en: "Bus Stop",
        name_ru: "Остановка автобуса"
      },
      motorway: {
        code: "&#128739;",
        name_en: "Motorway",
        name_ru: "Автомагистраль"
      },
      railway_track: {
        code: "&#128740;",
        name_en: "Railway Track",
        name_ru: "Железнодорожные пути"
      },
      oil_drum: {
        code: "&#128738;",
        name_en: "Oil Drum",
        name_ru: "Бочка нефти"
      },
      fuel_pump: {
        code: "&#9981;",
        name_en: "Fuel Pump",
        name_ru: "Топливная колонка"
      },
      police_car_light: {
        code: "&#128680;",
        name_en: "Police Car Light",
        name_ru: "Сигнал полиции (мигалка)"
      },
      horizontal_traffic_light: {
        code: "&#128677;",
        name_en: "Horizontal Traffic Light",
        name_ru: "Светофор (горизонтальный)"
      },
      vertical_traffic_light: {
        code: "&#128678;",
        name_en: "Vertical Traffic Light",
        name_ru: "Светофор (вертикальный)"
      },
      stop_sign: {
        code: "&#128721;",
        name_en: "Stop Sign",
        name_ru: "Знак «Стоп»"
      },
      construction: {
        code: "&#128679;",
        name_en: "Construction",
        name_ru: "Дорожные работы"
      },
      anchor: {
        code: "&#9875;",
        name_en: "Anchor",
        name_ru: "Якорь"
      },
      sailboat: {
        code: "&#9973;",
        name_en: "Sailboat",
        name_ru: "Парусная лодка"
      },
      canoe: {
        code: "&#128758;",
        name_en: "Canoe",
        name_ru: "Каноэ"
      },
      speedboat: {
        code: "&#128676;",
        name_en: "Speedboat",
        name_ru: "Катер (скоростная лодка)"
      },
      passenger_ship: {
        code: "&#128755;",
        name_en: "Passenger Ship",
        name_ru: "Пассажирский корабль"
      },
      ferry: {
        code: "&#9972;",
        name_en: "Ferry",
        name_ru: "Паром"
      },
      motor_boat: {
        code: "&#128741;",
        name_en: "Motor Boat",
        name_ru: "Моторная лодка"
      },
      ship: {
        code: "&#128674;",
        name_en: "Ship",
        name_ru: "Корабль"
      },
      airplane: {
        code: "&#9992;",
        name_en: "Airplane",
        name_ru: "Самолёт"
      },
      small_airplane: {
        code: "&#128745;",
        name_en: "Small Airplane",
        name_ru: "Небольшой самолёт"
      },
      airplane_departure: {
        code: "&#128747;",
        name_en: "Airplane Departure",
        name_ru: "Самолёт на взлёте"
      },
      airplane_arriving: {
        code: "&#128748;",
        name_en: "Airplane Arriving",
        name_ru: "Самолёт на посадке"
      },
      seat: {
        code: "&#128186;",
        name_en: "Seat",
        name_ru: "Сидение"
      },
      helicopter: {
        code: "&#128641;",
        name_en: "Helicopter",
        name_ru: "Вертолёт"
      },
      suspension_railway: {
        code: "&#128671;",
        name_en: "Suspension Railway",
        name_ru: "Подвесная железная дорога"
      },
      mountain_cableway: {
        code: "&#128672;",
        name_en: "Mountain Cableway",
        name_ru: "Горная канатная дорога"
      },
      aerial_tramway: {
        code: "&#128673;",
        name_en: "Aerial Tramway",
        name_ru: "Воздушный трамвай (канатка)"
      },
      satellite: {
        code: "&#128752;",
        name_en: "Satellite",
        name_ru: "Спутник"
      },
      rocket: {
        code: "&#128640;",
        name_en: "Rocket",
        name_ru: "Ракета"
      },
      flying_saucer: {
        code: "&#128760;",
        name_en: "Flying Saucer",
        name_ru: "Летающая тарелка"
      },
      bellhop_bell: {
        code: "&#128718;",
        name_en: "Bellhop Bell",
        name_ru: "Звонок (в отеле)"
      },
      luggage: {
        code: "&#129523;",
        name_en: "Luggage",
        name_ru: "Багаж"
      },
      hourglass_done: {
        code: "&#8987;",
        name_en: "Hourglass Done",
        name_ru: "Песочные часы (прошло)"
      },
      hourglass_not_done: {
        code: "&#9203;",
        name_en: "Hourglass Not Done",
        name_ru: "Песочные часы (идёт)"
      },
      watch: {
        code: "&#8986;",
        name_en: "Watch",
        name_ru: "Наручные часы"
      },
      alarm_clock: {
        code: "&#9200;",
        name_en: "Alarm Clock",
        name_ru: "Будильник"
      },
      stopwatch: {
        code: "&#9201;",
        name_en: "Stopwatch",
        name_ru: "Секундомер"
      },
      timer_clock: {
        code: "&#9202;",
        name_en: "Timer Clock",
        name_ru: "Таймер"
      },
      mantelpiece_clock: {
        code: "&#128368;",
        name_en: "Mantelpiece Clock",
        name_ru: "Часы на каминной полке"
      },
      twelve_o_clock: {
        code: "&#128347;",
        name_en: "Twelve O’Clock",
        name_ru: "12:00"
      },
      twelve_thirty: {
        code: "&#128359;",
        name_en: "Twelve-Thirty",
        name_ru: "12:30"
      },
      one_o_clock: {
        code: "&#128336;",
        name_en: "One O’Clock",
        name_ru: "1:00"
      },
      one_thirty: {
        code: "&#128348;",
        name_en: "One-Thirty",
        name_ru: "1:30"
      },
      two_o_clock: {
        code: "&#128337;",
        name_en: "Two O’Clock",
        name_ru: "2:00"
      },
      two_thirty: {
        code: "&#128349;",
        name_en: "Two-Thirty",
        name_ru: "2:30"
      },
      three_o_clock: {
        code: "&#128338;",
        name_en: "Three O’Clock",
        name_ru: "3:00"
      },
      three_thirty: {
        code: "&#128350;",
        name_en: "Three-Thirty",
        name_ru: "3:30"
      },
      four_o_clock: {
        code: "&#128339;",
        name_en: "Four O’Clock",
        name_ru: "4:00"
      },
      four_thirty: {
        code: "&#128351;",
        name_en: "Four-Thirty",
        name_ru: "4:30"
      },
      five_o_clock: {
        code: "&#128340;",
        name_en: "Five O’Clock",
        name_ru: "5:00"
      },
      five_thirty: {
        code: "&#128352;",
        name_en: "Five-Thirty",
        name_ru: "5:30"
      },
      six_o_clock: {
        code: "&#128341;",
        name_en: "Six O’Clock",
        name_ru: "6:00"
      },
      six_thirty: {
        code: "&#128353;",
        name_en: "Six-Thirty",
        name_ru: "6:30"
      },
      seven_o_clock: {
        code: "&#128342;",
        name_en: "Seven O’Clock",
        name_ru: "7:00"
      },
      seven_thirty: {
        code: "&#128354;",
        name_en: "Seven-Thirty",
        name_ru: "7:30"
      },
      eight_o_clock: {
        code: "&#128343;",
        name_en: "Eight O’Clock",
        name_ru: "8:00"
      },
      eight_thirty: {
        code: "&#128355;",
        name_en: "Eight-Thirty",
        name_ru: "8:30"
      },
      nine_o_clock: {
        code: "&#128344;",
        name_en: "Nine O’Clock",
        name_ru: "9:00"
      },
      nine_thirty: {
        code: "&#128356;",
        name_en: "Nine-Thirty",
        name_ru: "9:30"
      },
      ten_o_clock: {
        code: "&#128345;",
        name_en: "Ten O’Clock",
        name_ru: "10:00"
      },
      ten_thirty: {
        code: "&#128357;",
        name_en: "Ten-Thirty",
        name_ru: "10:30"
      },
      eleven_o_clock: {
        code: "&#128346;",
        name_en: "Eleven O’Clock",
        name_ru: "11:00"
      },
      eleven_thirty: {
        code: "&#128358;",
        name_en: "Eleven-Thirty",
        name_ru: "11:30"
      },
      new_moon: {
        code: "&#127761;",
        name_en: "New Moon",
        name_ru: "Новая луна"
      },
      waxing_crescent_moon: {
        code: "&#127762;",
        name_en: "Waxing Crescent Moon",
        name_ru: "Растущий полумесяц"
      },
      first_quarter_moon: {
        code: "&#127763;",
        name_en: "First Quarter Moon",
        name_ru: "Первая четверть луны"
      },
      waxing_gibbous_moon: {
        code: "&#127764;",
        name_en: "Waxing Gibbous Moon",
        name_ru: "Растущая луна (выпуклая)"
      },
      full_moon: {
        code: "&#127765;",
        name_en: "Full Moon",
        name_ru: "Полнолуние"
      },
      waning_gibbous_moon: {
        code: "&#127766;",
        name_en: "Waning Gibbous Moon",
        name_ru: "Убывающая луна (выпуклая)"
      },
      last_quarter_moon: {
        code: "&#127767;",
        name_en: "Last Quarter Moon",
        name_ru: "Последняя четверть луны"
      },
      waning_crescent_moon: {
        code: "&#127768;",
        name_en: "Waning Crescent Moon",
        name_ru: "Стареющий полумесяц"
      },
      crescent_moon: {
        code: "&#127769;",
        name_en: "Crescent Moon",
        name_ru: "Полумесяц"
      },
      new_moon_face: {
        code: "&#127770;",
        name_en: "New Moon Face",
        name_ru: "Луна в новолуние (с лицом)"
      },
      first_quarter_moon_face: {
        code: "&#127771;",
        name_en: "First Quarter Moon Face",
        name_ru: "Луна в первую четверть (с лицом)"
      },
      last_quarter_moon_face: {
        code: "&#127772;",
        name_en: "Last Quarter Moon Face",
        name_ru: "Луна в последнюю четверть (с лицом)"
      },
      thermometer: {
        code: "&#127777;",
        name_en: "Thermometer",
        name_ru: "Термометр"
      },
      sun: {
        code: "&#9728;",
        name_en: "Sun",
        name_ru: "Солнце"
      },
      full_moon_face: {
        code: "&#127773;",
        name_en: "Full Moon Face",
        name_ru: "Полная луна (с лицом)"
      },
      sun_with_face: {
        code: "&#127774;",
        name_en: "Sun with Face",
        name_ru: "Солнце с лицом"
      },
      star: {
        code: "&#11088;",
        name_en: "Star",
        name_ru: "Звезда"
      },
      glowing_star: {
        code: "&#127775;",
        name_en: "Glowing Star",
        name_ru: "Сверкающая звезда"
      },
      shooting_star: {
        code: "&#127776;",
        name_en: "Shooting Star",
        name_ru: "Падающая звезда"
      },
      cloud: {
        code: "&#9729;",
        name_en: "Cloud",
        name_ru: "Облако"
      },
      sun_behind_cloud: {
        code: "&#9925;",
        name_en: "Sun Behind Cloud",
        name_ru: "Солнце за облаком"
      },
      cloud_with_lightning_and_rain: {
        code: "&#9928;",
        name_en: "Cloud with Lightning and Rain",
        name_ru: "Облако с молнией и дождём"
      },
      sun_behind_small_cloud: {
        code: "&#127780;",
        name_en: "Sun Behind Small Cloud",
        name_ru: "Солнце за небольшим облаком"
      },
      sun_behind_large_cloud: {
        code: "&#127781;",
        name_en: "Sun Behind Large Cloud",
        name_ru: "Солнце за большим облаком"
      },
      sun_behind_rain_cloud: {
        code: "&#127782;",
        name_en: "Sun Behind Rain Cloud",
        name_ru: "Солнце за дождевым облаком"
      },
      cloud_with_rain: {
        code: "&#127783;",
        name_en: "Cloud with Rain",
        name_ru: "Облако с дождём"
      },
      cloud_with_snow: {
        code: "&#127784;",
        name_en: "Cloud with Snow",
        name_ru: "Облако со снегом"
      },
      cloud_with_lightning: {
        code: "&#127785;",
        name_en: "Cloud with Lightning",
        name_ru: "Облако с молнией"
      },
      tornado: {
        code: "&#127786;",
        name_en: "Tornado",
        name_ru: "Торнадо"
      },
      fog: {
        code: "&#127787;",
        name_en: "Fog",
        name_ru: "Туман"
      },
      wind_face: {
        code: "&#127788;",
        name_en: "Wind Face",
        name_ru: "Лицо ветра"
      },
      cyclone: {
        code: "&#127744;",
        name_en: "Cyclone",
        name_ru: "Циклон (закрученная туча)"
      },
      rainbow: {
        code: "&#127752;",
        name_en: "Rainbow",
        name_ru: "Радуга"
      },
      closed_umbrella: {
        code: "&#127746;",
        name_en: "Closed Umbrella",
        name_ru: "Закрытый зонт"
      },
      umbrella: {
        code: "&#9730;",
        name_en: "Umbrella",
        name_ru: "Зонтик"
      },
      umbrella_with_rain_drops: {
        code: "&#9748;",
        name_en: "Umbrella with Rain Drops",
        name_ru: "Зонтик под дождём"
      },
      umbrella_on_ground: {
        code: "&#9969;",
        name_en: "Umbrella on Ground",
        name_ru: "Зонт (на пляже)"
      },
      high_voltage: {
        code: "&#9889;",
        name_en: "High Voltage",
        name_ru: "Молния (высокое напряжение)"
      },
      snowflake: {
        code: "&#10052;",
        name_en: "Snowflake",
        name_ru: "Снежинка"
      },
      snowman: {
        code: "&#9731;",
        name_en: "Snowman",
        name_ru: "Снеговик"
      },
      snowman_without_snow: {
        code: "&#9924;",
        name_en: "Snowman Without Snow",
        name_ru: "Снеговик (без снега)"
      },
      comet: {
        code: "&#9732;",
        name_en: "Comet",
        name_ru: "Комета"
      },
      fire: {
        code: "&#128293;",
        name_en: "Fire",
        name_ru: "Огонь"
      },
      droplet: {
        code: "&#128167;",
        name_en: "Droplet",
        name_ru: "Капля (воды)"
      },
      water_wave: {
        code: "&#127754;",
        name_en: "Water Wave",
        name_ru: "Морская волна"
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
        name_ru: "Светильник Джека (Тыква)"
      },
      christmas_tree: {
        code: "&#127876;",
        name_en: "Christmas Tree",
        name_ru: "Рождественская ёлка"
      },
      fireworks: {
        code: "&#127878;",
        name_en: "Fireworks",
        name_ru: "Фейерверк"
      },
      sparkler: {
        code: "&#127879;",
        name_en: "Sparkler",
        name_ru: "Бенгальский огонь"
      },
      firecracker: {
        code: "&#129512;",
        name_en: "Firecracker",
        name_ru: "Петарда"
      },
      sparkles: {
        code: "&#10024;",
        name_en: "Sparkles",
        name_ru: "Сияние (блёстки)"
      },
      balloon: {
        code: "&#127880;",
        name_en: "Balloon",
        name_ru: "Воздушный шар"
      },
      party_popper: {
        code: "&#127881;",
        name_en: "Party Popper",
        name_ru: "Хлопушка (вечеринка)"
      },
      confetti_ball: {
        code: "&#127882;",
        name_en: "Confetti Ball",
        name_ru: "Конфетти"
      },
      tanabata_tree: {
        code: "&#127883;",
        name_en: "Tanabata Tree",
        name_ru: "Дерево Танабата"
      },
      pine_decoration: {
        code: "&#127885;",
        name_en: "Pine Decoration",
        name_ru: "Украшение из веток сосны"
      },
      japanese_dolls: {
        code: "&#127886;",
        name_en: "Japanese Dolls",
        name_ru: "Японские куклы (Хина)"
      },
      carp_streamer: {
        code: "&#127887;",
        name_en: "Carp Streamer",
        name_ru: "Флажки в виде карпов"
      },
      wind_chime: {
        code: "&#127888;",
        name_en: "Wind Chime",
        name_ru: "Колокольчик на ветру"
      },
      moon_viewing_ceremony: {
        code: "&#127889;",
        name_en: "Moon Viewing Ceremony",
        name_ru: "Любование луной (Цукими)"
      },
      red_envelope: {
        code: "&#129511;",
        name_en: "Red Envelope",
        name_ru: "Красный конверт (китайская традиция)"
      },
      ribbon: {
        code: "&#127872;",
        name_en: "Ribbon",
        name_ru: "Ленточка"
      },
      wrapped_gift: {
        code: "&#127873;",
        name_en: "Wrapped Gift",
        name_ru: "Подарок (упакованный)"
      },
      reminder_ribbon: {
        code: "&#127895;",
        name_en: "Reminder Ribbon",
        name_ru: "Памятная лента"
      },
      admission_tickets: {
        code: "&#127903;",
        name_en: "Admission Tickets",
        name_ru: "Входные билеты"
      },
      ticket: {
        code: "&#127915;",
        name_en: "Ticket",
        name_ru: "Билет"
      },
      military_medal: {
        code: "&#127894;",
        name_en: "Military Medal",
        name_ru: "Военная медаль"
      },
      trophy: {
        code: "&#127942;",
        name_en: "Trophy",
        name_ru: "Кубок"
      },
      sports_medal: {
        code: "&#127941;",
        name_en: "Sports Medal",
        name_ru: "Спортивная медаль"
      },
      gold_medal: {
        code: "&#129351;",
        name_en: "1st Place Medal",
        name_ru: "Золотая медаль (1 место)"
      },
      silver_medal: {
        code: "&#129352;",
        name_en: "2nd Place Medal",
        name_ru: "Серебряная медаль (2 место)"
      },
      bronze_medal: {
        code: "&#129353;",
        name_en: "3rd Place Medal",
        name_ru: "Бронзовая медаль (3 место)"
      },
    
      // 2. Спорт и игры
      soccer_ball: {
        code: "&#9917;",
        name_en: "Soccer Ball",
        name_ru: "Футбольный мяч"
      },
      baseball: {
        code: "&#9918;",
        name_en: "Baseball",
        name_ru: "Бейсбольный мяч"
      },
      softball: {
        code: "&#129358;",
        name_en: "Softball",
        name_ru: "Софтбольный мяч"
      },
      basketball: {
        code: "&#127936;",
        name_en: "Basketball",
        name_ru: "Баскетбольный мяч"
      },
      volleyball: {
        code: "&#127952;",
        name_en: "Volleyball",
        name_ru: "Волейбольный мяч"
      },
      american_football: {
        code: "&#127944;",
        name_en: "American Football",
        name_ru: "Американский футбол"
      },
      rugby_football: {
        code: "&#127945;",
        name_en: "Rugby Football",
        name_ru: "Регби"
      },
      tennis: {
        code: "&#127934;",
        name_en: "Tennis",
        name_ru: "Теннис"
      },
      flying_disc: {
        code: "&#129359;",
        name_en: "Flying Disc",
        name_ru: "Летающий диск (Фрисби)"
      },
      bowling: {
        code: "&#127923;",
        name_en: "Bowling",
        name_ru: "Боулинг"
      },
      cricket_game: {
        code: "&#127951;",
        name_en: "Cricket Game",
        name_ru: "Крикет"
      },
      field_hockey: {
        code: "&#127953;",
        name_en: "Field Hockey",
        name_ru: "Хоккей на траве"
      },
      ice_hockey: {
        code: "&#127954;",
        name_en: "Ice Hockey",
        name_ru: "Хоккей на льду"
      },
      lacrosse: {
        code: "&#129357;",
        name_en: "Lacrosse",
        name_ru: "Лакросс"
      },
      ping_pong: {
        code: "&#127955;",
        name_en: "Ping Pong",
        name_ru: "Настольный теннис"
      },
      badminton: {
        code: "&#127992;",
        name_en: "Badminton",
        name_ru: "Бадминтон"
      },
      boxing_glove: {
        code: "&#129354;",
        name_en: "Boxing Glove",
        name_ru: "Боксёрская перчатка"
      },
      martial_arts_uniform: {
        code: "&#129355;",
        name_en: "Martial Arts Uniform",
        name_ru: "Кимоно / форма для боевых искусств"
      },
      goal_net: {
        code: "&#129349;",
        name_en: "Goal Net",
        name_ru: "Спортивные ворота (сетка)"
      },
      flag_in_hole: {
        code: "&#9971;",
        name_en: "Flag in Hole",
        name_ru: "Лунка с флажком (гольф)"
      },
      ice_skate: {
        code: "&#9976;",
        name_en: "Ice Skate",
        name_ru: "Конёк"
      },
      fishing_pole: {
        code: "&#127907;",
        name_en: "Fishing Pole",
        name_ru: "Удочка"
      },
      running_shirt: {
        code: "&#127933;",
        name_en: "Running Shirt",
        name_ru: "Майка для бега (номера)"
      },
      skis: {
        code: "&#127935;",
        name_en: "Skis",
        name_ru: "Лыжи"
      },
      sled: {
        code: "&#128759;",
        name_en: "Sled",
        name_ru: "Санки"
      },
      curling_stone: {
        code: "&#129356;",
        name_en: "Curling Stone",
        name_ru: "Керлинг (камень)"
      },
      direct_hit: {
        code: "&#127919;",
        name_en: "Direct Hit",
        name_ru: "Дартс (точное попадание)"
      },
      pool_8_ball: {
        code: "&#127921;",
        name_en: "Pool 8 Ball",
        name_ru: "Бильярдный шар 8"
      },
      crystal_ball: {
        code: "&#128302;",
        name_en: "Crystal Ball",
        name_ru: "Хрустальный шар"
      },
      nazar_amulet: {
        code: "&#129535;",
        name_en: "Nazar Amulet",
        name_ru: "Глаз Фатимы (амулет)"
      },
      video_game: {
        code: "&#127918;",
        name_en: "Video Game",
        name_ru: "Видеоигра (геймпад)"
      },
      joystick: {
        code: "&#128377;",
        name_en: "Joystick",
        name_ru: "Джойстик"
      },
      slot_machine: {
        code: "&#127920;",
        name_en: "Slot Machine",
        name_ru: "Игровой автомат"
      },
      game_die: {
        code: "&#127922;",
        name_en: "Game Die",
        name_ru: "Кубик (кости)"
      },
      puzzle_piece: {
        code: "&#129513;",
        name_en: "Puzzle Piece",
        name_ru: "Пазл (деталь)"
      },
      teddy_bear: {
        code: "&#129528;",
        name_en: "Teddy Bear",
        name_ru: "Плюшевый мишка"
      },
      spade_suit: {
        code: "&#9824;",
        name_en: "Spade Suit",
        name_ru: "Масть пик"
      },
      heart_suit: {
        code: "&#9829;",
        name_en: "Heart Suit",
        name_ru: "Масть черв"
      },
      diamond_suit: {
        code: "&#9830;",
        name_en: "Diamond Suit",
        name_ru: "Масть бубен"
      },
      club_suit: {
        code: "&#9827;",
        name_en: "Club Suit",
        name_ru: "Масть треф"
      },
      chess_pawn: {
        code: "&#9823;",
        name_en: "Chess Pawn",
        name_ru: "Шахматная пешка"
      },
      joker: {
        code: "&#127183;",
        name_en: "Joker",
        name_ru: "Джокер"
      },
      mahjong_red_dragon: {
        code: "&#126980;",
        name_en: "Mahjong Red Dragon",
        name_ru: "Маджонг (Красный дракон)"
      },
      flower_playing_cards: {
        code: "&#127924;",
        name_en: "Flower Playing Cards",
        name_ru: "Цветочные игральные карты (Ханафуда)"
      },
      performing_arts: {
        code: "&#127917;",
        name_en: "Performing Arts",
        name_ru: "Театральное искусство (маски)"
      },
      framed_picture: {
        code: "&#128444;",
        name_en: "Framed Picture",
        name_ru: "Картина в рамке"
      },
      artist_palette: {
        code: "&#127912;",
        name_en: "Artist Palette",
        name_ru: "Палитра художника"
      },
      thread: {
        code: "&#129525;",
        name_en: "Thread",
        name_ru: "Нитка (катушка)"
      },
      yarn: {
        code: "&#129526;",
        name_en: "Yarn",
        name_ru: "Пряжа (клубок)"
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
        name_ru: "Очки"
      },
      sunglasses: {
        code: "&#128374;",
        name_en: "Sunglasses",
        name_ru: "Солнечные очки"
      },
      goggles: {
        code: "&#129405;",
        name_en: "Goggles",
        name_ru: "Защитные очки"
      },
      lab_coat: {
        code: "&#129404;",
        name_en: "Lab Coat",
        name_ru: "Лабораторный халат"
      },
      necktie: {
        code: "&#128084;",
        name_en: "Necktie",
        name_ru: "Галстук"
      },
      t_shirt: {
        code: "&#128085;",
        name_en: "T-Shirt",
        name_ru: "Футболка"
      },
      jeans: {
        code: "&#128086;",
        name_en: "Jeans",
        name_ru: "Джинсы"
      },
      scarf: {
        code: "&#129507;",
        name_en: "Scarf",
        name_ru: "Шарф"
      },
      gloves: {
        code: "&#129508;",
        name_en: "Gloves",
        name_ru: "Перчатки"
      },
      coat: {
        code: "&#129509;",
        name_en: "Coat",
        name_ru: "Пальто / куртка"
      },
      socks: {
        code: "&#129510;",
        name_en: "Socks",
        name_ru: "Носки"
      },
      dress: {
        code: "&#128087;",
        name_en: "Dress",
        name_ru: "Платье"
      },
      kimono: {
        code: "&#128088;",
        name_en: "Kimono",
        name_ru: "Кимоно"
      },
      bikini: {
        code: "&#128089;",
        name_en: "Bikini",
        name_ru: "Бикини"
      },
      woman_clothes: {
        code: "&#128090;",
        name_en: "Woman’s Clothes",
        name_ru: "Женская одежда (блузка)"
      },
      purse: {
        code: "&#128091;",
        name_en: "Purse",
        name_ru: "Дамская сумочка"
      },
      handbag: {
        code: "&#128092;",
        name_en: "Handbag",
        name_ru: "Сумочка"
      },
      clutch_bag: {
        code: "&#128093;",
        name_en: "Clutch Bag",
        name_ru: "Клатч"
      },
      shopping_bags: {
        code: "&#128717;",
        name_en: "Shopping Bags",
        name_ru: "Сумки для покупок"
      },
      backpack: {
        code: "&#127890;",
        name_en: "Backpack",
        name_ru: "Рюкзак"
      },
      man_shoe: {
        code: "&#128094;",
        name_en: "Man’s Shoe",
        name_ru: "Мужская обувь"
      },
      running_shoe: {
        code: "&#128095;",
        name_en: "Running Shoe",
        name_ru: "Кроссовок"
      },
      hiking_boot: {
        code: "&#129406;",
        name_en: "Hiking Boot",
        name_ru: "Походный ботинок"
      },
      flat_shoe: {
        code: "&#129407;",
        name_en: "Flat Shoe",
        name_ru: "Балетка / обувь без каблука"
      },
      high_heeled_shoe: {
        code: "&#128096;",
        name_en: "High-Heeled Shoe",
        name_ru: "Туфля на каблуке"
      },
      sandal: {
        code: "&#128097;",
        name_en: "Woman’s Sandal",
        name_ru: "Женская сандалия"
      },
      boot: {
        code: "&#128098;",
        name_en: "Woman’s Boot",
        name_ru: "Женский сапог"
      },
      crown: {
        code: "&#128081;",
        name_en: "Crown",
        name_ru: "Корона"
      },
      womans_hat: {
        code: "&#128082;",
        name_en: "Woman’s Hat",
        name_ru: "Женская шляпа"
      },
      top_hat: {
        code: "&#127913;",
        name_en: "Top Hat",
        name_ru: "Цилиндр"
      },
      mortar_board: {
        code: "&#127891;",
        name_en: "Graduation Cap",
        name_ru: "Выпускная шапка"
      },
      billed_cap: {
        code: "&#129506;",
        name_en: "Billed Cap",
        name_ru: "Кепка / бейсболка"
      },
      rescue_worker_helmet: {
        code: "&#9937;",
        name_en: "Rescue Worker Helmet",
        name_ru: "Защитная каска с крестом"
      },
      prayer_beads: {
        code: "&#128255;",
        name_en: "Prayer Beads",
        name_ru: "Чётки"
      },
      lipstick: {
        code: "&#128132;",
        name_en: "Lipstick",
        name_ru: "Помада"
      },
      ring: {
        code: "&#128141;",
        name_en: "Ring",
        name_ru: "Кольцо"
      },
      gem_stone: {
        code: "&#128142;",
        name_en: "Gem Stone",
        name_ru: "Драгоценный камень"
      },
      mute: {
        code: "&#128263;",
        name_en: "Muted Speaker",
        name_ru: "Звук выключен (динамик)"
      },
      speaker: {
        code: "&#128264;",
        name_en: "Speaker Low Volume",
        name_ru: "Динамик (низкая громкость)"
      },
      sound: {
        code: "&#128265;",
        name_en: "Speaker Medium Volume",
        name_ru: "Динамик (средняя громкость)"
      },
      loud_sound: {
        code: "&#128266;",
        name_en: "Speaker High Volume",
        name_ru: "Динамик (высокая громкость)"
      },
      loudspeaker: {
        code: "&#128226;",
        name_en: "Loudspeaker",
        name_ru: "Громкоговоритель"
      },
      mega: {
        code: "&#128227;",
        name_en: "Megaphone",
        name_ru: "Мегафон"
      },
      postal_horn: {
        code: "&#128239;",
        name_en: "Postal Horn",
        name_ru: "Почтовый рожок"
      },
      bell: {
        code: "&#128276;",
        name_en: "Bell",
        name_ru: "Колокол"
      },
      no_bell: {
        code: "&#128277;",
        name_en: "Bell with Slash",
        name_ru: "Колокол (без звука)"
      },
      musical_score: {
        code: "&#127932;",
        name_en: "Musical Score",
        name_ru: "Нотная партитура"
      },
      musical_note: {
        code: "&#127925;",
        name_en: "Musical Note",
        name_ru: "Музыкальная нота"
      },
      notes: {
        code: "&#127926;",
        name_en: "Musical Notes",
        name_ru: "Музыкальные ноты"
      },
      studio_microphone: {
        code: "&#127897;",
        name_en: "Studio Microphone",
        name_ru: "Студийный микрофон"
      },
      level_slider: {
        code: "&#127898;",
        name_en: "Level Slider",
        name_ru: "Слайдер громкости"
      },
      control_knobs: {
        code: "&#127899;",
        name_en: "Control Knobs",
        name_ru: "Крутилки (регуляторы)"
      },
      microphone: {
        code: "&#127908;",
        name_en: "Microphone",
        name_ru: "Микрофон"
      },
      headphones: {
        code: "&#127911;",
        name_en: "Headphones",
        name_ru: "Наушники"
      },
      radio: {
        code: "&#128251;",
        name_en: "Radio",
        name_ru: "Радио"
      },
      saxophone: {
        code: "&#127927;",
        name_en: "Saxophone",
        name_ru: "Саксофон"
      },
      guitar: {
        code: "&#127928;",
        name_en: "Guitar",
        name_ru: "Гитара"
      },
      musical_keyboard: {
        code: "&#127929;",
        name_en: "Musical Keyboard",
        name_ru: "Клавиши (синтезатор)"
      },
      trumpet: {
        code: "&#127930;",
        name_en: "Trumpet",
        name_ru: "Труба"
      },
      violin: {
        code: "&#127931;",
        name_en: "Violin",
        name_ru: "Скрипка"
      },
      drum: {
        code: "&#129345;",
        name_en: "Drum",
        name_ru: "Барабан"
      },
      iphone: {
        code: "&#128241;",
        name_en: "Mobile Phone",
        name_ru: "Мобильный телефон"
      },
      calling: {
        code: "&#128242;",
        name_en: "Mobile Phone with Arrow",
        name_ru: "Телефон (вызов)"
      },
      phone: {
        code: "&#9742;",
        name_en: "Telephone",
        name_ru: "Телефонный аппарат"
      },
      telephone_receiver: {
        code: "&#128222;",
        name_en: "Telephone Receiver",
        name_ru: "Телефонная трубка"
      },
      pager: {
        code: "&#128223;",
        name_en: "Pager",
        name_ru: "Пейджер"
      },
      fax: {
        code: "&#128224;",
        name_en: "Fax Machine",
        name_ru: "Факс"
      },
      battery: {
        code: "&#128267;",
        name_en: "Battery",
        name_ru: "Батарея"
      },
      electric_plug: {
        code: "&#128268;",
        name_en: "Electric Plug",
        name_ru: "Электрическая вилка"
      },
      computer: {
        code: "&#128187;",
        name_en: "Laptop Computer",
        name_ru: "Ноутбук"
      },
      desktop_computer: {
        code: "&#128421;",
        name_en: "Desktop Computer",
        name_ru: "Настольный компьютер"
      },
      printer: {
        code: "&#128424;",
        name_en: "Printer",
        name_ru: "Принтер"
      },
      keyboard: {
        code: "&#9000;",
        name_en: "Keyboard",
        name_ru: "Клавиатура"
      },
      mouse: {
        code: "&#128433;",
        name_en: "Computer Mouse",
        name_ru: "Компьютерная мышь"
      },
      trackball: {
        code: "&#128434;",
        name_en: "Trackball",
        name_ru: "Трекбол"
      },
      minidisc: {
        code: "&#128189;",
        name_en: "Computer Disk",
        name_ru: "Мини-диск"
      },
      floppy_disk: {
        code: "&#128190;",
        name_en: "Floppy Disk",
        name_ru: "Флоппи-диск"
      },
      cd: {
        code: "&#128191;",
        name_en: "Optical Disc",
        name_ru: "Компакт-диск (CD)"
      },
      dvd: {
        code: "&#128192;",
        name_en: "DVD",
        name_ru: "DVD-диск"
      },
      abacus: {
        code: "&#129518;",
        name_en: "Abacus",
        name_ru: "Счёты"
      },
      movie_camera: {
        code: "&#127909;",
        name_en: "Movie Camera",
        name_ru: "Кинокамера"
      },
      film_strip: {
        code: "&#127902;",
        name_en: "Film Frames",
        name_ru: "Киноплёнка (кадры)"
      },
      film_projector: {
        code: "&#128253;",
        name_en: "Film Projector",
        name_ru: "Кинопроектор"
      },
      clapper: {
        code: "&#127916;",
        name_en: "Clapper Board",
        name_ru: "Хлопушка для съёмки"
      },
      tv: {
        code: "&#128250;",
        name_en: "Television",
        name_ru: "Телевизор"
      },
      camera: {
        code: "&#128247;",
        name_en: "Camera",
        name_ru: "Фотокамера"
      },
      camera_flash: {
        code: "&#128248;",
        name_en: "Camera with Flash",
        name_ru: "Камера со вспышкой"
      },
      video_camera: {
        code: "&#128249;",
        name_en: "Video Camera",
        name_ru: "Видеокамера"
      },
      vhs: {
        code: "&#128252;",
        name_en: "Videocassette",
        name_ru: "Видеокассета"
      },
      mag: {
        code: "&#128269;",
        name_en: "Magnifying Glass Tilted Left",
        name_ru: "Лупа (влево)"
      },
      mag_right: {
        code: "&#128270;",
        name_en: "Magnifying Glass Tilted Right",
        name_ru: "Лупа (вправо)"
      },
      candle: {
        code: "&#128367;",
        name_en: "Candle",
        name_ru: "Свеча"
      },
      bulb: {
        code: "&#128161;",
        name_en: "Light Bulb",
        name_ru: "Лампочка"
      },
      flashlight: {
        code: "&#128294;",
        name_en: "Flashlight",
        name_ru: "Фонарик"
      },
      izakaya_lantern: {
        code: "&#127982;",
        name_en: "Red Paper Lantern",
        name_ru: "Красный бумажный фонарь"
      },
      notebook_with_decorative_cover: {
        code: "&#128212;",
        name_en: "Notebook with Decorative Cover",
        name_ru: "Блокнот с узором"
      },
      closed_book: {
        code: "&#128213;",
        name_en: "Closed Book",
        name_ru: "Закрытая книга"
      },
      book: {
        code: "&#128214;",
        name_en: "Open Book",
        name_ru: "Открытая книга"
      },
      green_book: {
        code: "&#128215;",
        name_en: "Green Book",
        name_ru: "Зелёная книга"
      },
      blue_book: {
        code: "&#128216;",
        name_en: "Blue Book",
        name_ru: "Синяя книга"
      },
      orange_book: {
        code: "&#128217;",
        name_en: "Orange Book",
        name_ru: "Оранжевая книга"
      },
      books: {
        code: "&#128218;",
        name_en: "Books",
        name_ru: "Книги"
      },
      notebook: {
        code: "&#128211;",
        name_en: "Notebook",
        name_ru: "Блокнот"
      },
      ledger: {
        code: "&#128210;",
        name_en: "Ledger",
        name_ru: "Учётная книга"
      },
      page_with_curl: {
        code: "&#128195;",
        name_en: "Page with Curl",
        name_ru: "Лист с загнутым уголком"
      },
      scroll: {
        code: "&#128220;",
        name_en: "Scroll",
        name_ru: "Свиток"
      },
      page_facing_up: {
        code: "&#128196;",
        name_en: "Page Facing Up",
        name_ru: "Лист (текст)"
      },
      newspaper: {
        code: "&#128240;",
        name_en: "Newspaper",
        name_ru: "Газета"
      },
      newspaper_roll: {
        code: "&#128478;",
        name_en: "Rolled-Up Newspaper",
        name_ru: "Скрученная газета"
      },
      bookmark_tabs: {
        code: "&#128209;",
        name_en: "Bookmark Tabs",
        name_ru: "Закладки (несколько)"
      },
      bookmark: {
        code: "&#128278;",
        name_en: "Bookmark",
        name_ru: "Закладка"
      },
      label: {
        code: "&#127991;",
        name_en: "Label",
        name_ru: "Ярлык/этикетка"
      },
      moneybag: {
        code: "&#128176;",
        name_en: "Money Bag",
        name_ru: "Мешок денег"
      },
      yen: {
        code: "&#128180;",
        name_en: "Yen Banknote",
        name_ru: "Банкнота йены"
      },
      dollar: {
        code: "&#128181;",
        name_en: "Dollar Banknote",
        name_ru: "Банкнота доллара"
      },
      euro: {
        code: "&#128182;",
        name_en: "Euro Banknote",
        name_ru: "Банкнота евро"
      },
      pound: {
        code: "&#128183;",
        name_en: "Pound Banknote",
        name_ru: "Банкнота фунта"
      },
      money_with_wings: {
        code: "&#128184;",
        name_en: "Money with Wings",
        name_ru: "Деньги с крыльями"
      },
      credit_card: {
        code: "&#128179;",
        name_en: "Credit Card",
        name_ru: "Банковская карта"
      },
      receipt: {
        code: "&#129534;",
        name_en: "Receipt",
        name_ru: "Чек/квитанция"
      },
      chart: {
        code: "&#128185;",
        name_en: "Chart Increasing with Yen",
        name_ru: "График роста (йена)"
      },
      currency_exchange: {
        code: "&#128177;",
        name_en: "Currency Exchange",
        name_ru: "Обмен валюты"
      },
      heavy_dollar_sign: {
        code: "&#128178;",
        name_en: "Heavy Dollar Sign",
        name_ru: "Жирный знак доллара"
      },
      email: {
        code: "&#9993;",
        name_en: "Envelope",
        name_ru: "Конверт"
      },
      e_mail: {
        code: "&#128231;",
        name_en: "E-Mail Symbol",
        name_ru: "Электронная почта"
      },
      incoming_envelope: {
        code: "&#128232;",
        name_en: "Incoming Envelope",
        name_ru: "Входящий конверт"
      },
      envelope_with_arrow: {
        code: "&#128233;",
        name_en: "Envelope with Arrow",
        name_ru: "Конверт со стрелкой"
      },
      outbox_tray: {
        code: "&#128228;",
        name_en: "Outbox Tray",
        name_ru: "Исходящая корзина/ящик"
      },
      inbox_tray: {
        code: "&#128229;",
        name_en: "Inbox Tray",
        name_ru: "Входящая корзина/ящик"
      },
      package: {
        code: "&#128230;",
        name_en: "Package",
        name_ru: "Посылка"
      },
      mailbox: {
        code: "&#128235;",
        name_en: "Closed Mailbox with Raised Flag",
        name_ru: "Почтовый ящик (закрыт, флажок поднят)"
      },
      mailbox_closed: {
        code: "&#128234;",
        name_en: "Closed Mailbox with Lowered Flag",
        name_ru: "Почтовый ящик (закрыт, флажок опущен)"
      },
      mailbox_with_mail: {
        code: "&#128236;",
        name_en: "Open Mailbox with Raised Flag",
        name_ru: "Открытый ящик (флажок поднят)"
      },
      mailbox_with_no_mail: {
        code: "&#128237;",
        name_en: "Open Mailbox with Lowered Flag",
        name_ru: "Открытый ящик (флажок опущен)"
      },
      postbox: {
        code: "&#128238;",
        name_en: "Postbox",
        name_ru: "Почтовый ящик (старый)"
      },
      ballot_box: {
        code: "&#128499;",
        name_en: "Ballot Box with Ballot",
        name_ru: "Урна для голосования"
      },
      pencil2: {
        code: "&#9999;",
        name_en: "Pencil",
        name_ru: "Карандаш"
      },
      black_nib: {
        code: "&#10002;",
        name_en: "Black Nib",
        name_ru: "Чёрное перо (ручка)"
      },
      fountain_pen: {
        code: "&#128395;",
        name_en: "Fountain Pen",
        name_ru: "Перьевая ручка"
      },
      pen: {
        code: "&#128394;",
        name_en: "Pen",
        name_ru: "Ручка"
      },
      paintbrush: {
        code: "&#128396;",
        name_en: "Paintbrush",
        name_ru: "Кисточка"
      },
      crayon: {
        code: "&#128397;",
        name_en: "Crayon",
        name_ru: "Мелок"
      },
      memo: {
        code: "&#128221;",
        name_en: "Memo",
        name_ru: "Заметка (блокнот)"
      },
      briefcase: {
        code: "&#128188;",
        name_en: "Briefcase",
        name_ru: "Портфель"
      },
      file_folder: {
        code: "&#128193;",
        name_en: "File Folder",
        name_ru: "Папка"
      },
      open_file_folder: {
        code: "&#128194;",
        name_en: "Open File Folder",
        name_ru: "Открытая папка"
      },
      card_index_dividers: {
        code: "&#128450;",
        name_en: "Card Index Dividers",
        name_ru: "Разделители картотеки"
      },
      date: {
        code: "&#128197;",
        name_en: "Calendar",
        name_ru: "Календарь (дата)"
      },
      calendar: {
        code: "&#128198;",
        name_en: "Tear-Off Calendar",
        name_ru: "Отрывной календарь"
      },
      spiral_notepad: {
        code: "&#128466;",
        name_en: "Spiral Notepad",
        name_ru: "Спиральный блокнот"
      },
      spiral_calendar: {
        code: "&#128467;",
        name_en: "Spiral Calendar",
        name_ru: "Спиральный календарь"
      },
      card_index: {
        code: "&#128199;",
        name_en: "Card Index",
        name_ru: "Картотека"
      },
      chart_with_upwards_trend: {
        code: "&#128200;",
        name_en: "Chart Increasing",
        name_ru: "График роста"
      },
      chart_with_downwards_trend: {
        code: "&#128201;",
        name_en: "Chart Decreasing",
        name_ru: "График падения"
      },
      bar_chart: {
        code: "&#128202;",
        name_en: "Bar Chart",
        name_ru: "Столбчатая диаграмма"
      },
      clipboard: {
        code: "&#128203;",
        name_en: "Clipboard",
        name_ru: "Буфер / планшет"
      },
      pushpin: {
        code: "&#128204;",
        name_en: "Pushpin",
        name_ru: "Канцелярская кнопка"
      },
      round_pushpin: {
        code: "&#128205;",
        name_en: "Round Pushpin",
        name_ru: "Кнопка с круглой головкой"
      },
      paperclip: {
        code: "&#128206;",
        name_en: "Paperclip",
        name_ru: "Скрепка"
      },
      linked_paperclips: {
        code: "&#128391;",
        name_en: "Linked Paperclips",
        name_ru: "Соединённые скрепки"
      },
      straight_ruler: {
        code: "&#128207;",
        name_en: "Straight Edge Ruler",
        name_ru: "Прямая линейка"
      },
      triangular_ruler: {
        code: "&#128208;",
        name_en: "Triangular Ruler",
        name_ru: "Треугольная линейка"
      },
      scissors: {
        code: "&#9986;",
        name_en: "Scissors",
        name_ru: "Ножницы"
      },
      card_box: {
        code: "&#128451;",
        name_en: "Card File Box",
        name_ru: "Коробка для карточек"
      },
      file_cabinet: {
        code: "&#128452;",
        name_en: "File Cabinet",
        name_ru: "Шкаф для документов"
      },
      wastebasket: {
        code: "&#128465;",
        name_en: "Wastebasket",
        name_ru: "Мусорная корзина"
      },
      lock: {
        code: "&#128274;",
        name_en: "Locked",
        name_ru: "Замок (закрыт)"
      },
      unlock: {
        code: "&#128275;",
        name_en: "Unlocked",
        name_ru: "Замок (открыт)"
      },
      lock_with_ink_pen: {
        code: "&#128271;",
        name_en: "Locked with Pen",
        name_ru: "Замок с пером (электронная подпись)"
      },
      closed_lock_with_key: {
        code: "&#128272;",
        name_en: "Locked with Key",
        name_ru: "Замок с ключом"
      },
      key: {
        code: "&#128273;",
        name_en: "Key",
        name_ru: "Ключ"
      },
      old_key: {
        code: "&#128477;",
        name_en: "Old Key",
        name_ru: "Старый ключ"
      },
      hammer: {
        code: "&#128296;",
        name_en: "Hammer",
        name_ru: "Молоток"
      },
      pick: {
        code: "&#9935;",
        name_en: "Pick",
        name_ru: "Кирка"
      },
      hammer_and_pick: {
        code: "&#9874;",
        name_en: "Hammer and Pick",
        name_ru: "Молот и кирка"
      },
      hammer_and_wrench: {
        code: "&#128736;",
        name_en: "Hammer and Wrench",
        name_ru: "Молоток и гаечный ключ"
      },
      dagger: {
        code: "&#128481;",
        name_en: "Dagger",
        name_ru: "Кинжал"
      },
      crossed_swords: {
        code: "&#9876;",
        name_en: "Crossed Swords",
        name_ru: "Скрещённые мечи"
      },
      gun: {
        code: "&#128299;",
        name_en: "Water Pistol",
        name_ru: "Пистолет (водный)"
      },
      bow_and_arrow: {
        code: "&#127993;",
        name_en: "Bow and Arrow",
        name_ru: "Лук со стрелой"
      },
      shield: {
        code: "&#128737;",
        name_en: "Shield",
        name_ru: "Щит"
      },
      wrench: {
        code: "&#128295;",
        name_en: "Wrench",
        name_ru: "Гаечный ключ"
      },
      nut_and_bolt: {
        code: "&#128297;",
        name_en: "Nut and Bolt",
        name_ru: "Гайка и болт"
      },
      gear: {
        code: "&#9881;",
        name_en: "Gear",
        name_ru: "Шестерёнка"
      },
      clamp: {
        code: "&#128476;",
        name_en: "Clamp",
        name_ru: "Тиски / зажим"
      },
      balance_scale: {
        code: "&#9878;",
        name_en: "Balance Scale",
        name_ru: "Весы"
      },
      link: {
        code: "&#128279;",
        name_en: "Link",
        name_ru: "Звено цепи / ссылка"
      },
      chains: {
        code: "&#9939;",
        name_en: "Chains",
        name_ru: "Цепи"
      },
      toolbox: {
        code: "&#129520;",
        name_en: "Toolbox",
        name_ru: "Ящик с инструментами"
      },
      magnet: {
        code: "&#129522;",
        name_en: "Magnet",
        name_ru: "Магнит"
      },
      alembic: {
        code: "&#9879;",
        name_en: "Alembic",
        name_ru: "Алембик (химический реторт)"
      },
      test_tube: {
        code: "&#129514;",
        name_en: "Test Tube",
        name_ru: "Пробирка"
      },
      petri_dish: {
        code: "&#129515;",
        name_en: "Petri Dish",
        name_ru: "Чаша Петри"
      },
      dna: {
        code: "&#129516;",
        name_en: "DNA Double Helix",
        name_ru: "Спираль ДНК"
      },
      microscope: {
        code: "&#128300;",
        name_en: "Microscope",
        name_ru: "Микроскоп"
      },
      telescope: {
        code: "&#128301;",
        name_en: "Telescope",
        name_ru: "Телескоп"
      },
      satellite: {
        code: "&#128225;",
        name_en: "Satellite Antenna",
        name_ru: "Спутниковая антенна"
      },
      syringe: {
        code: "&#128137;",
        name_en: "Syringe",
        name_ru: "Шприц"
      },
      pill: {
        code: "&#128138;",
        name_en: "Pill",
        name_ru: "Таблетка"
      },
      door: {
        code: "&#128682;",
        name_en: "Door",
        name_ru: "Дверь"
      },
      bed: {
        code: "&#128719;",
        name_en: "Bed",
        name_ru: "Кровать"
      },
      couch_and_lamp: {
        code: "&#128715;",
        name_en: "Couch and Lamp",
        name_ru: "Диван и лампа"
      },
      toilet: {
        code: "&#128701;",
        name_en: "Toilet",
        name_ru: "Туалет"
      },
      shower: {
        code: "&#128703;",
        name_en: "Shower",
        name_ru: "Душ"
      },
      bathtub: {
        code: "&#128705;",
        name_en: "Bathtub",
        name_ru: "Ванна"
      },
      lotion_bottle: {
        code: "&#129524;",
        name_en: "Lotion Bottle",
        name_ru: "Бутылочка с лосьоном"
      },
      safety_pin: {
        code: "&#129527;",
        name_en: "Safety Pin",
        name_ru: "Предохранительная булавка"
      },
      broom: {
        code: "&#129529;",
        name_en: "Broom",
        name_ru: "Метла"
      },
      basket: {
        code: "&#129530;",
        name_en: "Basket",
        name_ru: "Корзина"
      },
      roll_of_paper: {
        code: "&#129531;",
        name_en: "Roll of Paper",
        name_ru: "Рулон бумаги"
      },
      soap: {
        code: "&#129532;",
        name_en: "Soap",
        name_ru: "Мыло"
      },
      sponge: {
        code: "&#129533;",
        name_en: "Sponge",
        name_ru: "Губка"
      },
      fire_extinguisher: {
        code: "&#129519;",
        name_en: "Fire Extinguisher",
        name_ru: "Огнетушитель"
      },
      shopping_cart: {
        code: "&#128722;",
        name_en: "Shopping Cart",
        name_ru: "Тележка для покупок"
      },
      smoking: {
        code: "&#128684;",
        name_en: "Cigarette",
        name_ru: "Сигарета"
      },
      coffin: {
        code: "&#9904;",
        name_en: "Coffin",
        name_ru: "Гроб"
      },
      funeral_urn: {
        code: "&#9905;",
        name_en: "Funeral Urn",
        name_ru: "Погребальная урна"
      },
      moyai: {
        code: "&#128511;",
        name_en: "Moai",
        name_ru: "Моаи (статуя)"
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
        name_ru: "Знак банкомата"
      },
      // 1173: 🚮 (#128686)
      litter_in_bin_sign: {
        code: "&#128686;",
        name_en: "Litter in Bin Sign",
        name_ru: "Знак выбрасывания мусора"
      },
      // 1174: 🚰 (#128688)
      potable_water: {
        code: "&#128688;",
        name_en: "Potable Water Symbol",
        name_ru: "Символ питьевой воды"
      },
      // 1175: ♿ (#9855)
      wheelchair_symbol: {
        code: "&#9855;",
        name_en: "Wheelchair Symbol",
        name_ru: "Знак инвалидной коляски"
      },
      // 1176: 🚹 (#128697)
      mens_room: {
        code: "&#128697;",
        name_en: "Men’s Room",
        name_ru: "Мужской туалет"
      },
      // 1177: 🚺 (#128698)
      womens_room: {
        code: "&#128698;",
        name_en: "Women’s Room",
        name_ru: "Женский туалет"
      },
      // 1178: 🚻 (#128699)
      restroom: {
        code: "&#128699;",
        name_en: "Restroom",
        name_ru: "Туалет (общий)"
      },
      // 1179: 🚼 (#128700)
      baby_symbol: {
        code: "&#128700;",
        name_en: "Baby Symbol",
        name_ru: "Знак младенца"
      },
      // 1180: 🚾 (#128702)
      wc: {
        code: "&#128702;",
        name_en: "Water Closet",
        name_ru: "Туалет (WC)"
      },
      // 1181: 🛂 (#128706)
      passport_control: {
        code: "&#128706;",
        name_en: "Passport Control",
        name_ru: "Паспортный контроль"
      },
      // 1182: 🛃 (#128707)
      customs: {
        code: "&#128707;",
        name_en: "Customs",
        name_ru: "Таможня"
      },
      // 1183: 🛄 (#128708)
      baggage_claim: {
        code: "&#128708;",
        name_en: "Baggage Claim",
        name_ru: "Выдача багажа"
      },
      // 1184: 🛅 (#128709)
      left_luggage: {
        code: "&#128709;",
        name_en: "Left Luggage",
        name_ru: "Камера хранения"
      },
      // 1185: ⚠ (#9888)
      warning: {
        code: "&#9888;",
        name_en: "Warning",
        name_ru: "Предупреждение"
      },
      // 1186: 🚸 (#128696)
      children_crossing: {
        code: "&#128696;",
        name_en: "Children Crossing",
        name_ru: "Переход детей"
      },
      // 1187: ⛔ (#9940)
      no_entry: {
        code: "&#9940;",
        name_en: "No Entry",
        name_ru: "Въезд запрещён"
      },
      // 1188: 🚫 (#128683)
      prohibited: {
        code: "&#128683;",
        name_en: "Prohibited",
        name_ru: "Запрещено"
      },
      // 1189: 🚳 (#128691)
      no_bicycles: {
        code: "&#128691;",
        name_en: "No Bicycles",
        name_ru: "Движение на велосипедах запрещено"
      },
      // 1190: 🚭 (#128685)
      no_smoking: {
        code: "&#128685;",
        name_en: "No Smoking",
        name_ru: "Курение запрещено"
      },
      // 1191: 🚯 (#128687)
      do_not_litter: {
        code: "&#128687;",
        name_en: "No Littering",
        name_ru: "Не мусорить"
      },
      // 1192: 🚱 (#128689)
      non_potable_water: {
        code: "&#128689;",
        name_en: "Non-Potable Water",
        name_ru: "Непитьевая вода"
      },
      // 1193: 🚷 (#128695)
      no_pedestrians: {
        code: "&#128695;",
        name_en: "No Pedestrians",
        name_ru: "Пешеходам вход запрещён"
      },
      // 1194: 📵 (#128245)
      no_mobile_phones: {
        code: "&#128245;",
        name_en: "No Mobile Phones",
        name_ru: "Запрещено использование мобильных"
      },
      // 1195: 🔞 (#128286)
      underage: {
        code: "&#128286;",
        name_en: "No One Under Eighteen",
        name_ru: "До 18 запрещено"
      },
      // 1196: ☢ (#9762)
      radioactive: {
        code: "&#9762;",
        name_en: "Radioactive",
        name_ru: "Радиоактивно"
      },
      // 1197: ☣ (#9763)
      biohazard: {
        code: "&#9763;",
        name_en: "Biohazard",
        name_ru: "Биологическая опасность"
      },
      // 1198: ⬆ (#11014)
      up_arrow: {
        code: "&#11014;",
        name_en: "Up Arrow",
        name_ru: "Стрелка вверх"
      },
      // 1199: ↗ (#8599)
      arrow_upper_right: {
        code: "&#8599;",
        name_en: "Up-Right Arrow",
        name_ru: "Стрелка вверх-вправо"
      },
      // 1200: ➡ (#10145)
      arrow_right: {
        code: "&#10145;",
        name_en: "Right Arrow",
        name_ru: "Стрелка вправо"
      },
      // 1201: ↘ (#8600)
      arrow_lower_right: {
        code: "&#8600;",
        name_en: "Down-Right Arrow",
        name_ru: "Стрелка вниз-вправо"
      },
      // 1202: ⬇ (#11015)
      down_arrow: {
        code: "&#11015;",
        name_en: "Down Arrow",
        name_ru: "Стрелка вниз"
      },
      // 1203: ↙ (#8601)
      arrow_lower_left: {
        code: "&#8601;",
        name_en: "Down-Left Arrow",
        name_ru: "Стрелка вниз-влево"
      },
      // 1204: ⬅ (#11013)
      arrow_left: {
        code: "&#11013;",
        name_en: "Left Arrow",
        name_ru: "Стрелка влево"
      },
      // 1205: ↖ (#8598)
      arrow_upper_left: {
        code: "&#8598;",
        name_en: "Up-Left Arrow",
        name_ru: "Стрелка вверх-влево"
      },
      // 1206: ↕ (#8597)
      arrow_up_down: {
        code: "&#8597;",
        name_en: "Up-Down Arrow",
        name_ru: "Стрелка вверх-вниз"
      },
      // 1207: ↔ (#8596)
      arrow_left_right: {
        code: "&#8596;",
        name_en: "Left-Right Arrow",
        name_ru: "Стрелка влево-вправо"
      },
      // 1208: ↩ (#8617)
      right_hook: {
        code: "&#8617;",
        name_en: "Right Arrow Curving Left",
        name_ru: "Стрелка вправо с загибом налево"
      },
      // 1209: ↪ (#8618)
      leftwards_arrow_with_hook: {
        code: "&#8618;",
        name_en: "Left Arrow Curving Right",
        name_ru: "Стрелка влево с загибом направо"
      },
      // 1210: ⤴ (#10548)
      arrow_heading_up: {
        code: "&#10548;",
        name_en: "Arrow Pointing Right Then Curving Up",
        name_ru: "Стрелка вправо, поворот вверх"
      },
      // 1211: ⤵ (#10549)
      arrow_heading_down: {
        code: "&#10549;",
        name_en: "Arrow Pointing Right Then Curving Down",
        name_ru: "Стрелка вправо, поворот вниз"
      },
      // 1212: 🔃 (#128259)
      arrows_clockwise: {
        code: "&#128259;",
        name_en: "Clockwise Arrows Button",
        name_ru: "Стрелки по часовой стрелке (цикличный)"
      },
      // 1213: 🔄 (#128260)
      arrows_counterclockwise: {
        code: "&#128260;",
        name_en: "Counterclockwise Arrows Button",
        name_ru: "Стрелки против часовой стрелки"
      },
      // 1214: 🔙 (#128281)
      back: {
        code: "&#128281;",
        name_en: "Back Arrow",
        name_ru: "Кнопка «Назад»"
      },
      // 1215: 🔚 (#128282)
      end: {
        code: "&#128282;",
        name_en: "End Arrow",
        name_ru: "Кнопка «Конец»"
      },
      // 1216: 🔛 (#128283)
      on: {
        code: "&#128283;",
        name_en: "On! Arrow",
        name_ru: "Кнопка «ON!»"
      },
      // 1217: 🔜 (#128284)
      soon: {
        code: "&#128284;",
        name_en: "Soon Arrow",
        name_ru: "Кнопка «Скоро»"
      },
      // 1218: 🔝 (#128285)
      top: {
        code: "&#128285;",
        name_en: "Top Arrow",
        name_ru: "Кнопка «Наверх»"
      },
      // 1219: 🛐 (#128720)
      place_of_worship: {
        code: "&#128720;",
        name_en: "Place of Worship",
        name_ru: "Место поклонения"
      },
      // 1220: ⚛ (#9883)
      atom_symbol: {
        code: "&#9883;",
        name_en: "Atom Symbol",
        name_ru: "Символ атома"
      },
      // 1221: 🕉 (#128329)
      om: {
        code: "&#128329;",
        name_en: "Om Symbol",
        name_ru: "Символ Ом"
      },
      // 1222: ✡ (#10017)
      star_of_david: {
        code: "&#10017;",
        name_en: "Star of David",
        name_ru: "Звезда Давида"
      },
      // 1223: ☸ (#9784)
      wheel_of_dharma: {
        code: "&#9784;",
        name_en: "Wheel of Dharma",
        name_ru: "Колесо Дхармы"
      },
      // 1224: ☯ (#9775)
      yin_yang: {
        code: "&#9775;",
        name_en: "Yin Yang",
        name_ru: "Инь-Ян"
      },
      // 1225: ✝ (#10013)
      latin_cross: {
        code: "&#10013;",
        name_en: "Latin Cross",
        name_ru: "Латинский крест"
      },
      // 1226: ☦ (#9766)
      orthodox_cross: {
        code: "&#9766;",
        name_en: "Orthodox Cross",
        name_ru: "Православный крест"
      },
      // 1227: ☪ (#9770)
      star_and_crescent: {
        code: "&#9770;",
        name_en: "Star and Crescent",
        name_ru: "Полумесяц и звезда"
      },
      // 1228: ☮ (#9774)
      peace_symbol: {
        code: "&#9774;",
        name_en: "Peace Symbol",
        name_ru: "Символ мира"
      },
      // 1229: 🕎 (#128334)
      menorah: {
        code: "&#128334;",
        name_en: "Menorah",
        name_ru: "Менора"
      },
      // 1230: 🔯 (#128303)
      six_pointed_star: {
        code: "&#128303;",
        name_en: "Dotted Six-Pointed Star",
        name_ru: "Шестиконечная звезда (с точками)"
      },
      // 1231: ♈ (#9800)
      aries: {
        code: "&#9800;",
        name_en: "Aries",
        name_ru: "Овен"
      },
      // 1232: ♉ (#9801)
      taurus: {
        code: "&#9801;",
        name_en: "Taurus",
        name_ru: "Телец"
      },
      // 1233: ♊ (#9802)
      gemini: {
        code: "&#9802;",
        name_en: "Gemini",
        name_ru: "Близнецы"
      },
      // 1234: ♋ (#9803)
      cancer: {
        code: "&#9803;",
        name_en: "Cancer",
        name_ru: "Рак"
      },
      // 1235: ♌ (#9804)
      leo: {
        code: "&#9804;",
        name_en: "Leo",
        name_ru: "Лев"
      },
      // 1236: ♍ (#9805)
      virgo: {
        code: "&#9805;",
        name_en: "Virgo",
        name_ru: "Дева"
      },
      // 1237: ♎ (#9806)
      libra: {
        code: "&#9806;",
        name_en: "Libra",
        name_ru: "Весы"
      },
      // 1238: ♏ (#9807)
      scorpius: {
        code: "&#9807;",
        name_en: "Scorpio",
        name_ru: "Скорпион"
      },
      // 1239: ♐ (#9808)
      sagittarius: {
        code: "&#9808;",
        name_en: "Sagittarius",
        name_ru: "Стрелец"
      },
      // 1240: ♑ (#9809)
      capricorn: {
        code: "&#9809;",
        name_en: "Capricorn",
        name_ru: "Козерог"
      },
      // 1241: ♒ (#9810)
      aquarius: {
        code: "&#9810;",
        name_en: "Aquarius",
        name_ru: "Водолей"
      },
      // 1242: ♓ (#9811)
      pisces: {
        code: "&#9811;",
        name_en: "Pisces",
        name_ru: "Рыбы"
      },
      // 1243: ⛎ (#9934)
      ophiuchus: {
        code: "&#9934;",
        name_en: "Ophiuchus",
        name_ru: "Змееносец"
      },
      // 1244: 🔀 (#128256)
      shuffle_tracks_button: {
        code: "&#128256;",
        name_en: "Shuffle Tracks Button",
        name_ru: "Перемешивание треков"
      },
      // 1245: 🔁 (#128257)
      repeat_button: {
        code: "&#128257;",
        name_en: "Repeat Button",
        name_ru: "Кнопка повтора"
      },
      // 1246: 🔂 (#128258)
      repeat_single_button: {
        code: "&#128258;",
        name_en: "Repeat Single Button",
        name_ru: "Кнопка повтора одного"
      },
      // 1247: ▶ (#9654)
      play_button: {
        code: "&#9654;",
        name_en: "Play Button",
        name_ru: "Кнопка «Играть»"
      },
      // 1248: ⏩ (#9193)
      fast_forward_button: {
        code: "&#9193;",
        name_en: "Fast-Forward Button",
        name_ru: "Быстрая перемотка вперёд"
      },
      // 1249: ⏭ (#9197)
      next_track_button: {
        code: "&#9197;",
        name_en: "Next Track Button",
        name_ru: "Следующий трек"
      },
      // 1250: ⏯ (#9199)
      play_or_pause_button: {
        code: "&#9199;",
        name_en: "Play or Pause Button",
        name_ru: "Играть / Пауза"
      },
      // 1251: ◀ (#9664)
      reverse_button: {
        code: "&#9664;",
        name_en: "Reverse Button",
        name_ru: "Кнопка назад (Reverse)"
      },
      // 1252: ⏪ (#9194)
      fast_reverse_button: {
        code: "&#9194;",
        name_en: "Fast Reverse Button",
        name_ru: "Быстрая перемотка назад"
      },
      // 1253: ⏮ (#9198)
      previous_track_button: {
        code: "&#9198;",
        name_en: "Previous Track Button",
        name_ru: "Предыдущий трек"
      },
      // 1254: 🔼 (#128316)
      upwards_button: {
        code: "&#128316;",
        name_en: "Upwards Button",
        name_ru: "Кнопка вверх"
      },
      // 1255: ⏫ (#9195)
      fast_up_button: {
        code: "&#9195;",
        name_en: "Fast Up Button",
        name_ru: "Быстрая перемотка вверх"
      },
      // 1256: 🔽 (#128317)
      downwards_button: {
        code: "&#128317;",
        name_en: "Downwards Button",
        name_ru: "Кнопка вниз"
      },
      // 1257: ⏬ (#9196)
      fast_down_button: {
        code: "&#9196;",
        name_en: "Fast Down Button",
        name_ru: "Быстрая перемотка вниз"
      },
      // 1258: ⏸ (#9208)
      pause_button: {
        code: "&#9208;",
        name_en: "Pause Button",
        name_ru: "Пауза"
      },
      // 1259: ⏹ (#9209)
      stop_button: {
        code: "&#9209;",
        name_en: "Stop Button",
        name_ru: "Стоп"
      },
      // 1260: ⏺ (#9210)
      record_button: {
        code: "&#9210;",
        name_en: "Record Button",
        name_ru: "Запись"
      },
      // 1261: ⏏ (#9167)
      eject_button: {
        code: "&#9167;",
        name_en: "Eject Button",
        name_ru: "Извлечение"
      },
      // 1262: 🎦 (#127910)
      cinema: {
        code: "&#127910;",
        name_en: "Cinema",
        name_ru: "Кинотеатр"
      },
      // 1263: 🔅 (#128261)
      dim_button: {
        code: "&#128261;",
        name_en: "Dim Button",
        name_ru: "Понижение яркости"
      },
      // 1264: 🔆 (#128262)
      bright_button: {
        code: "&#128262;",
        name_en: "Bright Button",
        name_ru: "Повышение яркости"
      },
      // 1265: 📶 (#128246)
      antenna_bars: {
        code: "&#128246;",
        name_en: "Antenna Bars",
        name_ru: "Уровень сигнала (сети)"
      },
      // 1266: 📳 (#128243)
      vibration_mode: {
        code: "&#128243;",
        name_en: "Vibration Mode",
        name_ru: "Режим вибрации"
      },
      // 1267: 📴 (#128244)
      mobile_phone_off: {
        code: "&#128244;",
        name_en: "Mobile Phone Off",
        name_ru: "Телефон выключен"
      },
      // 1268: ♀ (#9792)
      female_sign: {
        code: "&#9792;",
        name_en: "Female Sign",
        name_ru: "Женский символ"
      },
      // 1269: ♂ (#9794)
      male_sign: {
        code: "&#9794;",
        name_en: "Male Sign",
        name_ru: "Мужской символ"
      },
      // 1270: ⚕ (#9877)
      medical_symbol: {
        code: "&#9877;",
        name_en: "Medical Symbol",
        name_ru: "Медицинский символ"
      },
      // 1271: ♾ (#9854)
      infinity: {
        code: "&#9854;",
        name_en: "Infinity",
        name_ru: "Знак бесконечности"
      },
      // 1272: ♻ (#9851)
      recycle: {
        code: "&#9851;",
        name_en: "Recycle Symbol",
        name_ru: "Символ переработки"
      },
      // 1273: ⚜ (#9884)
      fleur_de_lis: {
        code: "&#9884;",
        name_en: "Fleur-de-lis",
        name_ru: "Флёр-де-лис"
      },
      // 1274: 🔱 (#128305)
      trident_emblem: {
        code: "&#128305;",
        name_en: "Trident Emblem",
        name_ru: "Эмблема трезубца"
      },
      // 1275: 📛 (#128219)
      name_badge: {
        code: "&#128219;",
        name_en: "Name Badge",
        name_ru: "Бейдж с именем"
      },
      // 1276: 🔰 (#128304)
      japanese_symbol_for_beginner: {
        code: "&#128304;",
        name_en: "Japanese Symbol for Beginner",
        name_ru: "Японский символ новичка"
      },
      // 1277: ⭕ (#11093)
      hollow_red_circle: {
        code: "&#11093;",
        name_en: "Hollow Red Circle",
        name_ru: "Пустой красный круг"
      },
      // 1278: ✅ (#9989)
      white_check_mark: {
        code: "&#9989;",
        name_en: "White Heavy Check Mark",
        name_ru: "Белая галочка"
      },
      // 1279: ☑ (#9745)
      ballot_box_with_check: {
        code: "&#9745;",
        name_en: "Ballot Box with Check",
        name_ru: "Флажок (галочка в квадратике)"
      },
      // 1280: ✔ (#10004)
      heavy_check_mark: {
        code: "&#10004;",
        name_en: "Heavy Check Mark",
        name_ru: "Галочка"
      },
      // 1281: ✖ (#10006)
      heavy_multiplication_x: {
        code: "&#10006;",
        name_en: "Heavy Multiplication X",
        name_ru: "Тяжёлый крест (крестик)"
      },
      // 1282: ❌ (#10060)
      cross_mark: {
        code: "&#10060;",
        name_en: "Cross Mark",
        name_ru: "Красный крест (запрещение)"
      },
      // 1283: ❎ (#10062)
      negative_squared_cross_mark: {
        code: "&#10062;",
        name_en: "Negative Squared Cross Mark",
        name_ru: "Квадратный крестик"
      },
      // 1284: ➕ (#10133)
      heavy_plus_sign: {
        code: "&#10133;",
        name_en: "Heavy Plus Sign",
        name_ru: "Знак сложения"
      },
      // 1285: ➖ (#10134)
      heavy_minus_sign: {
        code: "&#10134;",
        name_en: "Heavy Minus Sign",
        name_ru: "Знак вычитания"
      },
      // 1286: ➗ (#10135)
      heavy_division_sign: {
        code: "&#10135;",
        name_en: "Heavy Division Sign",
        name_ru: "Знак деления"
      },
      // 1287: ➰ (#10160)
      curly_loop: {
        code: "&#10160;",
        name_en: "Curly Loop",
        name_ru: "Фигурная петля"
      },
      // 1288: ➿ (#10175)
      double_curly_loop: {
        code: "&#10175;",
        name_en: "Double Curly Loop",
        name_ru: "Двойная фигурная петля"
      },
      // 1289: 〽 (#12349)
      part_alternation_mark: {
        code: "&#12349;",
        name_en: "Part Alternation Mark",
        name_ru: "Символ изменения части (〽)"
      },
      // 1290: ✳ (#10035)
      eight_spoked_asterisk: {
        code: "&#10035;",
        name_en: "Eight-Spoked Asterisk",
        name_ru: "Восьмилучевая звёздочка"
      },
      // 1291: ✴ (#10036)
      eight_pointed_black_star: {
        code: "&#10036;",
        name_en: "Eight-Pointed Star",
        name_ru: "Восьмиконечная чёрная звезда"
      },
      // 1292: ❇ (#10055)
      sparkle: {
        code: "&#10055;",
        name_en: "Sparkle",
        name_ru: "Искорка"
      },
      // 1293: ‼ (#8252)
      double_exclamation_mark: {
        code: "&#8252;",
        name_en: "Double Exclamation Mark",
        name_ru: "Двойной восклицательный знак"
      },
      // 1294: ⁉ (#8265)
      exclamation_question_mark: {
        code: "&#8265;",
        name_en: "Exclamation Question Mark",
        name_ru: "Восклицательно-вопросительный знак"
      },
      // 1295: ❓ (#10067)
      question_mark: {
        code: "&#10067;",
        name_en: "Question Mark",
        name_ru: "Вопросительный знак (красный)"
      },
      // 1296: ❔ (#10068)
      white_question_mark: {
        code: "&#10068;",
        name_en: "White Question Mark",
        name_ru: "Белый вопросительный знак"
      },
      // 1297: ❕ (#10069)
      white_exclamation_mark: {
        code: "&#10069;",
        name_en: "White Exclamation Mark",
        name_ru: "Белый восклицательный знак"
      },
      // 1298: ❗ (#10071)
      exclamation_mark: {
        code: "&#10071;",
        name_en: "Heavy Exclamation Mark",
        name_ru: "Восклицательный знак (тяжёлый)"
      },
      // 1299: 〰 (#12336)
      wavy_dash: {
        code: "&#12336;",
        name_en: "Wavy Dash",
        name_ru: "Волнистое тире"
      },
      // 1300: © (#169)
      copyright: {
        code: "&#169;",
        name_en: "Copyright",
        name_ru: "Авторское право"
      },
      // 1301: ® (#174)
      registered: {
        code: "&#174;",
        name_en: "Registered",
        name_ru: "Зарегистрированный знак"
      },
      // 1302: ™ (#8482)
      tm: {
        code: "&#8482;",
        name_en: "Trademark",
        name_ru: "Торговая марка"
      },
      // 1303: #️⃣ (#35;&#65039;&#8419;)
      keycap_hashtag: {
        code: "&#35;&#65039;&#8419;",
        name_en: "Keycap #",
        name_ru: "Клавиша #"
      },
      // 1304: *️⃣ (#42;&#65039;&#8419;)
      keycap_asterisk: {
        code: "&#42;&#65039;&#8419;",
        name_en: "Keycap *",
        name_ru: "Клавиша *"
      },
      // 1305: 0️⃣ (#48;&#65039;&#8419;)
      keycap_0: {
        code: "&#48;&#65039;&#8419;",
        name_en: "Keycap 0",
        name_ru: "Клавиша 0"
      },
      // 1306: 1️⃣ (#49;&#65039;&#8419;)
      keycap_1: {
        code: "&#49;&#65039;&#8419;",
        name_en: "Keycap 1",
        name_ru: "Клавиша 1"
      },
      // 1307: 2️⃣ (#50;&#65039;&#8419;)
      keycap_2: {
        code: "&#50;&#65039;&#8419;",
        name_en: "Keycap 2",
        name_ru: "Клавиша 2"
      },
      // 1308: 3️⃣ (#51;&#65039;&#8419;)
      keycap_3: {
        code: "&#51;&#65039;&#8419;",
        name_en: "Keycap 3",
        name_ru: "Клавиша 3"
      },
      // 1309: 4️⃣ (#52;&#65039;&#8419;)
      keycap_4: {
        code: "&#52;&#65039;&#8419;",
        name_en: "Keycap 4",
        name_ru: "Клавиша 4"
      },
      // 1310: 5️⃣ (#53;&#65039;&#8419;)
      keycap_5: {
        code: "&#53;&#65039;&#8419;",
        name_en: "Keycap 5",
        name_ru: "Клавиша 5"
      },
      // 1311: 6️⃣ (#54;&#65039;&#8419;)
      keycap_6: {
        code: "&#54;&#65039;&#8419;",
        name_en: "Keycap 6",
        name_ru: "Клавиша 6"
      },
      // 1312: 7️⃣ (#55;&#65039;&#8419;)
      keycap_7: {
        code: "&#55;&#65039;&#8419;",
        name_en: "Keycap 7",
        name_ru: "Клавиша 7"
      },
      // 1313: 8️⃣ (#56;&#65039;&#8419;)
      keycap_8: {
        code: "&#56;&#65039;&#8419;",
        name_en: "Keycap 8",
        name_ru: "Клавиша 8"
      },
      // 1314: 9️⃣ (#57;&#65039;&#8419;)
      keycap_9: {
        code: "&#57;&#65039;&#8419;",
        name_en: "Keycap 9",
        name_ru: "Клавиша 9"
      },
      // 1315: 🔟 (#128287)
      keycap_10: {
        code: "&#128287;",
        name_en: "Keycap 10",
        name_ru: "Клавиша 10"
      },
      // 1316: 🔠 (#128288)
      input_latin_uppercase: {
        code: "&#128288;",
        name_en: "Input Latin Uppercase",
        name_ru: "Раскладка латинских букв (прописные)"
      },
      // 1317: 🔡 (#128289)
      input_latin_lowercase: {
        code: "&#128289;",
        name_en: "Input Latin Lowercase",
        name_ru: "Раскладка латинских букв (строчные)"
      },
      // 1318: 🔢 (#128290)
      input_numbers: {
        code: "&#128290;",
        name_en: "Input Numbers",
        name_ru: "Цифровая раскладка"
      },
      // 1319: 🔣 (#128291)
      input_symbols: {
        code: "&#128291;",
        name_en: "Input Symbols",
        name_ru: "Раскладка символов"
      },
      // 1320: 🔤 (#128292)
      input_latin_letters: {
        code: "&#128292;",
        name_en: "Input Latin Letters",
        name_ru: "Раскладка латинских букв"
      },
      // 1321: 🅰 (#127344)
      a_button: {
        code: "&#127344;",
        name_en: "A Button (Blood Type)",
        name_ru: "Кнопка A (группа крови)"
      },
      // 1322: 🆎 (#127374)
      ab_button: {
        code: "&#127374;",
        name_en: "AB Button (Blood Type)",
        name_ru: "Кнопка AB (группа крови)"
      },
      // 1323: 🅱 (#127345)
      b_button: {
        code: "&#127345;",
        name_en: "B Button (Blood Type)",
        name_ru: "Кнопка B (группа крови)"
      },
      // 1324: 🆑 (#127377)
      cl_button: {
        code: "&#127377;",
        name_en: "CL Button",
        name_ru: "Кнопка «CL»"
      },
      // 1325: 🆒 (#127378)
      cool_button: {
        code: "&#127378;",
        name_en: "Cool Button",
        name_ru: "Кнопка «COOL»"
      },
      // 1326: 🆓 (#127379)
      free_button: {
        code: "&#127379;",
        name_en: "Free Button",
        name_ru: "Кнопка «FREE»"
      },
      // 1327: ℹ (#8505)
      information_source: {
        code: "&#8505;",
        name_en: "Information Source",
        name_ru: "Иконка «Информация»"
      },
      // 1328: 🆔 (#127380)
      id_button: {
        code: "&#127380;",
        name_en: "ID Button",
        name_ru: "Кнопка «ID»"
      },
      // 1329: Ⓜ (#9410)
      circled_m: {
        code: "&#9410;",
        name_en: "Circled M",
        name_ru: "Буква M в кружке"
      },
      // 1330: 🆕 (#127381)
      new_button: {
        code: "&#127381;",
        name_en: "NEW Button",
        name_ru: "Кнопка «NEW»"
      },
      // 1331: 🆖 (#127382)
      ng_button: {
        code: "&#127382;",
        name_en: "NG Button",
        name_ru: "Кнопка «NG»"
      },
      // 1332: 🅾 (#127358)
      o_button: {
        code: "&#127358;",
        name_en: "O Button (Blood Type)",
        name_ru: "Кнопка O (группа крови)"
      },
      // 1333: 🆗 (#127383)
      ok_button: {
        code: "&#127383;",
        name_en: "OK Button",
        name_ru: "Кнопка «OK»"
      },
      // 1334: 🅿 (#127359)
      p_button: {
        code: "&#127359;",
        name_en: "P Button (Parking)",
        name_ru: "Кнопка «P» (парковка)"
      },
      // 1335: 🆘 (#127384)
      sos_button: {
        code: "&#127384;",
        name_en: "SOS Button",
        name_ru: "Кнопка «SOS»"
      },
      // 1336: 🆙 (#127385)
      up_button: {
        code: "&#127385;",
        name_en: "UP Button",
        name_ru: "Кнопка «UP»"
      },
      // 1337: 🆚 (#127386)
      vs_button: {
        code: "&#127386;",
        name_en: "VS Button",
        name_ru: "Кнопка «VS»"
      },
      // 1338: 🈁 (#127489)
      japanese_here_button: {
        code: "&#127489;",
        name_en: "Japanese “Here” Button",
        name_ru: "Кнопка «Здесь» (на японском)"
      },
      // 1339: 🈂 (#127490)
      japanese_service_charge_button: {
        code: "&#127490;",
        name_en: "Japanese Service Charge Button",
        name_ru: "Кнопка «Плата за обслуживание»"
      },
      // 1340: 🈷 (#127543)
      japanese_monthly_amount_button: {
        code: "&#127543;",
        name_en: "Japanese “Monthly Amount” Button",
        name_ru: "Кнопка «Ежемесячная сумма»"
      },
      // 1341: 🈶 (#127542)
      japanese_not_free_of_charge_button: {
        code: "&#127542;",
        name_en: "Japanese “Not Free of Charge” Button",
        name_ru: "Кнопка «Платно»"
      },
      // 1342: 🈯 (#127535)
      japanese_reserved_button: {
        code: "&#127535;",
        name_en: "Japanese “Reserved” Button",
        name_ru: "Кнопка «Зарезервировано»"
      },
      // 1343: 🉐 (#127568)
      japanese_bargain_button: {
        code: "&#127568;",
        name_en: "Japanese “Bargain” Button",
        name_ru: "Кнопка «Выгодно»"
      },
      // 1344: 🈹 (#127545)
      japanese_discount_button: {
        code: "&#127545;",
        name_en: "Japanese “Discount” Button",
        name_ru: "Кнопка «Скидка»"
      },
      // 1345: 🈚 (#127514)
      japanese_free_of_charge_button: {
        code: "&#127514;",
        name_en: "Japanese “Free of Charge” Button",
        name_ru: "Кнопка «Бесплатно»"
      },
      // 1346: 🈲 (#127538)
      japanese_prohibited_button: {
        code: "&#127538;",
        name_en: "Japanese “Prohibited” Button",
        name_ru: "Кнопка «Запрещено»"
      },
      // 1347: 🉑 (#127569)
      japanese_acceptable_button: {
        code: "&#127569;",
        name_en: "Japanese “Acceptable” Button",
        name_ru: "Кнопка «Приемлемо»"
      },
      // 1348: 🈸 (#127544)
      japanese_application_button: {
        code: "&#127544;",
        name_en: "Japanese “Application” Button",
        name_ru: "Кнопка «Заявка»"
      },
      // 1349: 🈴 (#127540)
      japanese_passing_grade_button: {
        code: "&#127540;",
        name_en: "Japanese “Passing Grade” Button",
        name_ru: "Кнопка «Сдано»"
      },
      // 1350: 🈳 (#127539)
      japanese_vacancy_button: {
        code: "&#127539;",
        name_en: "Japanese “Vacancy” Button",
        name_ru: "Кнопка «Свободно»"
      },
      // 1351: ㊗ (#12951)
      japanese_congratulations_button: {
        code: "&#12951;",
        name_en: "Japanese “Congratulations” Button",
        name_ru: "Кнопка «Поздравляем»"
      },
      // 1352: ㊙ (#12953)
      japanese_secret_button: {
        code: "&#12953;",
        name_en: "Japanese “Secret” Button",
        name_ru: "Кнопка «Секрет»"
      },
      // 1353: 🈺 (#127546)
      japanese_open_for_business_button: {
        code: "&#127546;",
        name_en: "Japanese “Open for Business” Button",
        name_ru: "Кнопка «Открыто»"
      },
      // 1354: 🈵 (#127541)
      japanese_no_vacancy_button: {
        code: "&#127541;",
        name_en: "Japanese “No Vacancy” Button",
        name_ru: "Кнопка «Мест нет»"
      },
      // 1355: 🔴 (#128308)
      red_circle: {
        code: "&#128308;",
        name_en: "Red Circle",
        name_ru: "Красный круг"
      },
      // 1356: 🔵 (#128309)
      blue_circle: {
        code: "&#128309;",
        name_en: "Blue Circle",
        name_ru: "Синий круг"
      },
      // 1357: ⚪ (#9898)
      white_circle: {
        code: "&#9898;",
        name_en: "White Circle",
        name_ru: "Белый круг"
      },
      // 1358: ⚫ (#9899)
      black_circle: {
        code: "&#9899;",
        name_en: "Black Circle",
        name_ru: "Чёрный круг"
      },
      // 1359: ⬜ (#11036)
      white_large_square: {
        code: "&#11036;",
        name_en: "White Large Square",
        name_ru: "Большой белый квадрат"
      },
      // 1360: ⬛ (#11035)
      black_large_square: {
        code: "&#11035;",
        name_en: "Black Large Square",
        name_ru: "Большой чёрный квадрат"
      },
      // 1361: ◼ (#9724)
      black_medium_square: {
        code: "&#9724;",
        name_en: "Black Medium Square",
        name_ru: "Средний чёрный квадрат"
      },
      // 1362: ◻ (#9723)
      white_medium_square: {
        code: "&#9723;",
        name_en: "White Medium Square",
        name_ru: "Средний белый квадрат"
      },
      // 1363: ◽ (#9725)
      white_medium_small_square: {
        code: "&#9725;",
        name_en: "White Medium-Small Square",
        name_ru: "Средне-малый белый квадрат"
      },
      // 1364: ◾ (#9726)
      black_medium_small_square: {
        code: "&#9726;",
        name_en: "Black Medium-Small Square",
        name_ru: "Средне-малый чёрный квадрат"
      },
      // 1365: ▫ (#9643)
      white_small_square: {
        code: "&#9643;",
        name_en: "White Small Square",
        name_ru: "Малый белый квадрат"
      },
      // 1366: ▪ (#9642)
      black_small_square: {
        code: "&#9642;",
        name_en: "Black Small Square",
        name_ru: "Малый чёрный квадрат"
      },
      // 1367: 🔶 (#128310)
      large_orange_diamond: {
        code: "&#128310;",
        name_en: "Large Orange Diamond",
        name_ru: "Большой оранжевый ромб"
      },
      // 1368: 🔷 (#128311)
      large_blue_diamond: {
        code: "&#128311;",
        name_en: "Large Blue Diamond",
        name_ru: "Большой синий ромб"
      },
      // 1369: 🔸 (#128312)
      small_orange_diamond: {
        code: "&#128312;",
        name_en: "Small Orange Diamond",
        name_ru: "Малый оранжевый ромб"
      },
      // 1370: 🔹 (#128313)
      small_blue_diamond: {
        code: "&#128313;",
        name_en: "Small Blue Diamond",
        name_ru: "Малый синий ромб"
      },
      // 1371: 🔺 (#128314)
      small_red_triangle: {
        code: "&#128314;",
        name_en: "Small Red Triangle",
        name_ru: "Малый красный треугольник (вверх)"
      },
      // 1372: 🔻 (#128315)
      small_red_triangle_down: {
        code: "&#128315;",
        name_en: "Small Red Triangle Down",
        name_ru: "Малый красный треугольник (вниз)"
      },
      // 1373: 💠 (#128160)
      diamond_with_a_dot: {
        code: "&#128160;",
        name_en: "Diamond with a Dot",
        name_ru: "Ромб с точкой"
      },
      // 1374: 🔘 (#128280)
      radio_button: {
        code: "&#128280;",
        name_en: "Radio Button",
        name_ru: "Радиокнопка"
      },
      // 1375: 🔲 (#128306)
      black_square_button: {
        code: "&#128306;",
        name_en: "Black Square Button",
        name_ru: "Чёрная квадратная кнопка"
      },
      // 1376: 🔳 (#128307)
      white_square_button: {
        code: "&#128307;",
        name_en: "White Square Button",
        name_ru: "Белая квадратная кнопка"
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
        name_ru: "Клетчатый флаг"
      },
      triangular_flag: {
        code: "&#128681;",
        name_en: "Triangular Flag on Post",
        name_ru: "Треугольный флаг на мачте"
      },
      crossed_flags: {
        code: "&#127884;",
        name_en: "Crossed Flags",
        name_ru: "Перекрещенные флаги"
      },
      black_flag: {
        code: "&#127988;",
        name_en: "Black Flag",
        name_ru: "Чёрный флаг"
      },
      white_flag: {
        code: "&#127987;",
        name_en: "White Flag",
        name_ru: "Белый флаг"
      },
      rainbow_flag: {
        code: "&#127987;&#65039;&#8205;&#127752;",
        name_en: "Rainbow Flag",
        name_ru: "Радужный флаг"
      },
      pirate_flag: {
        code: "&#127988;&#8205;&#9760;&#65039;",
        name_en: "Pirate Flag",
        name_ru: "Пиратский флаг"
      },
    
      // Ниже — национальные флаги (ISO-коды)
      flag_ac: {
        code: "&#127462;&#127464;",
        name_en: "Flag: Ascension Island",
        name_ru: "Флаг: Остров Вознесения"
      },
      flag_ad: {
        code: "&#127462;&#127465;",
        name_en: "Flag: Andorra",
        name_ru: "Флаг: Андорра"
      },
      flag_ae: {
        code: "&#127462;&#127466;",
        name_en: "Flag: United Arab Emirates",
        name_ru: "Флаг: ОАЭ"
      },
      flag_af: {
        code: "&#127462;&#127467;",
        name_en: "Flag: Afghanistan",
        name_ru: "Флаг: Афганистан"
      },
      flag_ag: {
        code: "&#127462;&#127468;",
        name_en: "Flag: Antigua & Barbuda",
        name_ru: "Флаг: Антигуа и Барбуда"
      },
      flag_ai: {
        code: "&#127462;&#127470;",
        name_en: "Flag: Anguilla",
        name_ru: "Флаг: Ангилья"
      },
      flag_al: {
        code: "&#127462;&#127473;",
        name_en: "Flag: Albania",
        name_ru: "Флаг: Албания"
      },
      flag_am: {
        code: "&#127462;&#127474;",
        name_en: "Flag: Armenia",
        name_ru: "Флаг: Армения"
      },
      flag_ao: {
        code: "&#127462;&#127476;",
        name_en: "Flag: Angola",
        name_ru: "Флаг: Ангола"
      },
      flag_aq: {
        code: "&#127462;&#127478;",
        name_en: "Flag: Antarctica",
        name_ru: "Флаг: Антарктика"
      },
      flag_ar: {
        code: "&#127462;&#127479;",
        name_en: "Flag: Argentina",
        name_ru: "Флаг: Аргентина"
      },
      flag_as: {
        code: "&#127462;&#127480;",
        name_en: "Flag: American Samoa",
        name_ru: "Флаг: Американское Самоа"
      },
      flag_at: {
        code: "&#127462;&#127481;",
        name_en: "Flag: Austria",
        name_ru: "Флаг: Австрия"
      },
      flag_au: {
        code: "&#127462;&#127482;",
        name_en: "Flag: Australia",
        name_ru: "Флаг: Австралия"
      },
      flag_aw: {
        code: "&#127462;&#127484;",
        name_en: "Flag: Aruba",
        name_ru: "Флаг: Аруба"
      },
      flag_ax: {
        code: "&#127462;&#127485;",
        name_en: "Flag: Åland Islands",
        name_ru: "Флаг: Аландские острова"
      },
      flag_az: {
        code: "&#127462;&#127487;",
        name_en: "Flag: Azerbaijan",
        name_ru: "Флаг: Азербайджан"
      },
      flag_ba: {
        code: "&#127463;&#127462;",
        name_en: "Flag: Bosnia & Herzegovina",
        name_ru: "Флаг: Босния и Герцеговина"
      },
      flag_bb: {
        code: "&#127463;&#127463;",
        name_en: "Flag: Barbados",
        name_ru: "Флаг: Барбадос"
      },
      flag_bd: {
        code: "&#127463;&#127465;",
        name_en: "Flag: Bangladesh",
        name_ru: "Флаг: Бангладеш"
      },
      flag_be: {
        code: "&#127463;&#127466;",
        name_en: "Flag: Belgium",
        name_ru: "Флаг: Бельгия"
      },
      flag_bf: {
        code: "&#127463;&#127467;",
        name_en: "Flag: Burkina Faso",
        name_ru: "Флаг: Буркина-Фасо"
      },
      flag_bg: {
        code: "&#127463;&#127468;",
        name_en: "Flag: Bulgaria",
        name_ru: "Флаг: Болгария"
      },
      flag_bh: {
        code: "&#127463;&#127469;",
        name_en: "Flag: Bahrain",
        name_ru: "Флаг: Бахрейн"
      },
      flag_bi: {
        code: "&#127463;&#127470;",
        name_en: "Flag: Burundi",
        name_ru: "Флаг: Бурунди"
      },
      flag_bj: {
        code: "&#127463;&#127471;",
        name_en: "Flag: Benin",
        name_ru: "Флаг: Бенин"
      },
      flag_bl: {
        code: "&#127463;&#127473;",
        name_en: "Flag: St. Barthélemy",
        name_ru: "Флаг: Сен-Бартельми"
      },
      flag_bm: {
        code: "&#127463;&#127474;",
        name_en: "Flag: Bermuda",
        name_ru: "Флаг: Бермуды"
      },
      flag_bn: {
        code: "&#127463;&#127475;",
        name_en: "Flag: Brunei",
        name_ru: "Флаг: Бруней"
      },
      flag_bo: {
        code: "&#127463;&#127476;",
        name_en: "Flag: Bolivia",
        name_ru: "Флаг: Боливия"
      },
      flag_bq: {
        code: "&#127463;&#127478;",
        name_en: "Flag: Caribbean Netherlands",
        name_ru: "Флаг: Бонэйр, Синт-Эстатиус и Саба"
      },
      flag_br: {
        code: "&#127463;&#127479;",
        name_en: "Flag: Brazil",
        name_ru: "Флаг: Бразилия"
      },
      flag_bs: {
        code: "&#127463;&#127480;",
        name_en: "Flag: Bahamas",
        name_ru: "Флаг: Багамы"
      },
      flag_bt: {
        code: "&#127463;&#127481;",
        name_en: "Flag: Bhutan",
        name_ru: "Флаг: Бутан"
      },
      flag_bv: {
        code: "&#127463;&#127483;",
        name_en: "Flag: Bouvet Island",
        name_ru: "Флаг: Остров Буве"
      },
      flag_bw: {
        code: "&#127463;&#127484;",
        name_en: "Flag: Botswana",
        name_ru: "Флаг: Ботсвана"
      },
      flag_by: {
        code: "&#127463;&#127486;",
        name_en: "Flag: Belarus",
        name_ru: "Флаг: Беларусь"
      },
      flag_bz: {
        code: "&#127463;&#127487;",
        name_en: "Flag: Belize",
        name_ru: "Флаг: Белиз"
      },
      flag_ca: {
        code: "&#127464;&#127462;",
        name_en: "Flag: Canada",
        name_ru: "Флаг: Канада"
      },
      flag_cc: {
        code: "&#127464;&#127464;",
        name_en: "Flag: Cocos (Keeling) Islands",
        name_ru: "Флаг: Кокосовые острова"
      },
      flag_cd: {
        code: "&#127464;&#127465;",
        name_en: "Flag: Congo - Kinshasa",
        name_ru: "Флаг: ДР Конго"
      },
      flag_cf: {
        code: "&#127464;&#127467;",
        name_en: "Flag: Central African Republic",
        name_ru: "Флаг: ЦАР"
      },
      flag_cg: {
        code: "&#127464;&#127468;",
        name_en: "Flag: Congo - Brazzaville",
        name_ru: "Флаг: Республика Конго"
      },
      flag_ch: {
        code: "&#127464;&#127469;",
        name_en: "Flag: Switzerland",
        name_ru: "Флаг: Швейцария"
      },
      flag_ci: {
        code: "&#127464;&#127470;",
        name_en: "Flag: Côte d’Ivoire",
        name_ru: "Флаг: Кот-д’Ивуар"
      },
      flag_ck: {
        code: "&#127464;&#127472;",
        name_en: "Flag: Cook Islands",
        name_ru: "Флаг: Острова Кука"
      },
      flag_cl: {
        code: "&#127464;&#127473;",
        name_en: "Flag: Chile",
        name_ru: "Флаг: Чили"
      },
      flag_cm: {
        code: "&#127464;&#127474;",
        name_en: "Flag: Cameroon",
        name_ru: "Флаг: Камерун"
      },
      flag_cn: {
        code: "&#127464;&#127475;",
        name_en: "Flag: China",
        name_ru: "Флаг: Китай"
      },
      flag_co: {
        code: "&#127464;&#127476;",
        name_en: "Flag: Colombia",
        name_ru: "Флаг: Колумбия"
      },
      flag_cp: {
        code: "&#127464;&#127477;",
        name_en: "Flag: Clipperton Island",
        name_ru: "Флаг: Остров Клиппертон"
      },
      flag_cr: {
        code: "&#127464;&#127479;",
        name_en: "Flag: Costa Rica",
        name_ru: "Флаг: Коста-Рика"
      },
      flag_cu: {
        code: "&#127464;&#127482;",
        name_en: "Flag: Cuba",
        name_ru: "Флаг: Куба"
      },
      flag_cv: {
        code: "&#127464;&#127483;",
        name_en: "Flag: Cape Verde",
        name_ru: "Флаг: Кабо-Верде"
      },
      flag_cw: {
        code: "&#127464;&#127484;",
        name_en: "Flag: Curaçao",
        name_ru: "Флаг: Кюрасао"
      },
      flag_cx: {
        code: "&#127464;&#127485;",
        name_en: "Flag: Christmas Island",
        name_ru: "Флаг: Остров Рождества"
      },
      flag_cy: {
        code: "&#127464;&#127486;",
        name_en: "Flag: Cyprus",
        name_ru: "Флаг: Кипр"
      },
      flag_cz: {
        code: "&#127464;&#127487;",
        name_en: "Flag: Czechia",
        name_ru: "Флаг: Чехия"
      },
      flag_de: {
        code: "&#127465;&#127466;",
        name_en: "Flag: Germany",
        name_ru: "Флаг: Германия"
      },
      flag_dg: {
        code: "&#127465;&#127468;",
        name_en: "Flag: Diego Garcia",
        name_ru: "Флаг: Диего-Гарсия"
      },
      flag_dj: {
        code: "&#127465;&#127471;",
        name_en: "Flag: Djibouti",
        name_ru: "Флаг: Джибути"
      },
      flag_dk: {
        code: "&#127465;&#127472;",
        name_en: "Flag: Denmark",
        name_ru: "Флаг: Дания"
      },
      flag_dm: {
        code: "&#127465;&#127474;",
        name_en: "Flag: Dominica",
        name_ru: "Флаг: Доминика"
      },
      flag_do: {
        code: "&#127465;&#127476;",
        name_en: "Flag: Dominican Republic",
        name_ru: "Флаг: Доминиканская Республика"
      },
      flag_dz: {
        code: "&#127465;&#127487;",
        name_en: "Flag: Algeria",
        name_ru: "Флаг: Алжир"
      },
      flag_ea: {
        code: "&#127466;&#127462;",
        name_en: "Flag: Ceuta & Melilla",
        name_ru: "Флаг: Сеута и Мелилья"
      },
      flag_ec: {
        code: "&#127466;&#127464;",
        name_en: "Flag: Ecuador",
        name_ru: "Флаг: Эквадор"
      },
      flag_ee: {
        code: "&#127466;&#127466;",
        name_en: "Flag: Estonia",
        name_ru: "Флаг: Эстония"
      },
      flag_eg: {
        code: "&#127466;&#127468;",
        name_en: "Flag: Egypt",
        name_ru: "Флаг: Египет"
      },
      flag_eh: {
        code: "&#127466;&#127469;",
        name_en: "Flag: Western Sahara",
        name_ru: "Флаг: Западная Сахара"
      },
      flag_er: {
        code: "&#127466;&#127479;",
        name_en: "Flag: Eritrea",
        name_ru: "Флаг: Эритрея"
      },
      flag_es: {
        code: "&#127466;&#127480;",
        name_en: "Flag: Spain",
        name_ru: "Флаг: Испания"
      },
      flag_et: {
        code: "&#127466;&#127481;",
        name_en: "Flag: Ethiopia",
        name_ru: "Флаг: Эфиопия"
      },
      flag_eu: {
        code: "&#127466;&#127482;",
        name_en: "Flag: European Union",
        name_ru: "Флаг: Европейский союз"
      },
      flag_fi: {
        code: "&#127467;&#127470;",
        name_en: "Flag: Finland",
        name_ru: "Флаг: Финляндия"
      },
      flag_fj: {
        code: "&#127467;&#127471;",
        name_en: "Flag: Fiji",
        name_ru: "Флаг: Фиджи"
      },
      flag_fk: {
        code: "&#127467;&#127472;",
        name_en: "Flag: Falkland Islands",
        name_ru: "Флаг: Фолклендские острова"
      },
      flag_fm: {
        code: "&#127467;&#127474;",
        name_en: "Flag: Micronesia",
        name_ru: "Флаг: Федеративные Штаты Микронезии"
      },
      flag_fo: {
        code: "&#127467;&#127476;",
        name_en: "Flag: Faroe Islands",
        name_ru: "Флаг: Фарерские острова"
      },
      flag_fr: {
        code: "&#127467;&#127479;",
        name_en: "Flag: France",
        name_ru: "Флаг: Франция"
      },
      flag_ga: {
        code: "&#127468;&#127462;",
        name_en: "Flag: Gabon",
        name_ru: "Флаг: Габон"
      },
      flag_gb: {
        code: "&#127468;&#127463;",
        name_en: "Flag: United Kingdom",
        name_ru: "Флаг: Великобритания"
      },
      flag_gd: {
        code: "&#127468;&#127465;",
        name_en: "Flag: Grenada",
        name_ru: "Флаг: Гренада"
      },
      flag_ge: {
        code: "&#127468;&#127466;",
        name_en: "Flag: Georgia",
        name_ru: "Флаг: Грузия"
      },
      flag_gf: {
        code: "&#127468;&#127467;",
        name_en: "Flag: French Guiana",
        name_ru: "Флаг: Французская Гвиана"
      },
      flag_gg: {
        code: "&#127468;&#127468;",
        name_en: "Flag: Guernsey",
        name_ru: "Флаг: Гернси"
      },
      flag_gh: {
        code: "&#127468;&#127469;",
        name_en: "Flag: Ghana",
        name_ru: "Флаг: Гана"
      },
      flag_gi: {
        code: "&#127468;&#127470;",
        name_en: "Flag: Gibraltar",
        name_ru: "Флаг: Гибралтар"
      },
      flag_gl: {
        code: "&#127468;&#127473;",
        name_en: "Flag: Greenland",
        name_ru: "Флаг: Гренландия"
      },
      flag_gm: {
        code: "&#127468;&#127474;",
        name_en: "Flag: Gambia",
        name_ru: "Флаг: Гамбия"
      },
      flag_gn: {
        code: "&#127468;&#127475;",
        name_en: "Flag: Guinea",
        name_ru: "Флаг: Гвинея"
      },
      flag_gp: {
        code: "&#127468;&#127477;",
        name_en: "Flag: Guadeloupe",
        name_ru: "Флаг: Гваделупа"
      },
      flag_gq: {
        code: "&#127468;&#127478;",
        name_en: "Flag: Equatorial Guinea",
        name_ru: "Флаг: Экваториальная Гвинея"
      },
      flag_gr: {
        code: "&#127468;&#127479;",
        name_en: "Flag: Greece",
        name_ru: "Флаг: Греция"
      },
      flag_gs: {
        code: "&#127468;&#127480;",
        name_en: "Flag: South Georgia & South Sandwich Islands",
        name_ru: "Флаг: Юж. Георгия и Юж. Сандвичевы Острова"
      },
      flag_gt: {
        code: "&#127468;&#127481;",
        name_en: "Flag: Guatemala",
        name_ru: "Флаг: Гватемала"
      },
      flag_gu: {
        code: "&#127468;&#127482;",
        name_en: "Flag: Guam",
        name_ru: "Флаг: Гуам"
      },
      flag_gw: {
        code: "&#127468;&#127484;",
        name_en: "Flag: Guinea-Bissau",
        name_ru: "Флаг: Гвинея-Бисау"
      },
      flag_gy: {
        code: "&#127468;&#127486;",
        name_en: "Flag: Guyana",
        name_ru: "Флаг: Гайана"
      },
      flag_hk: {
        code: "&#127469;&#127472;",
        name_en: "Flag: Hong Kong SAR China",
        name_ru: "Флаг: Гонконг (САР)"
      },
      flag_hm: {
        code: "&#127469;&#127474;",
        name_en: "Flag: Heard & McDonald Islands",
        name_ru: "Флаг: Острова Херд и Макдональд"
      },
      flag_hn: {
        code: "&#127469;&#127475;",
        name_en: "Flag: Honduras",
        name_ru: "Флаг: Гондурас"
      },
      flag_hr: {
        code: "&#127469;&#127479;",
        name_en: "Flag: Croatia",
        name_ru: "Флаг: Хорватия"
      },
      flag_ht: {
        code: "&#127469;&#127481;",
        name_en: "Flag: Haiti",
        name_ru: "Флаг: Гаити"
      },
      flag_hu: {
        code: "&#127469;&#127482;",
        name_en: "Flag: Hungary",
        name_ru: "Флаг: Венгрия"
      },
      flag_ic: {
        code: "&#127470;&#127464;",
        name_en: "Flag: Canary Islands",
        name_ru: "Флаг: Канарские острова"
      },
      flag_id: {
        code: "&#127470;&#127465;",
        name_en: "Flag: Indonesia",
        name_ru: "Флаг: Индонезия"
      },
      flag_ie: {
        code: "&#127470;&#127466;",
        name_en: "Flag: Ireland",
        name_ru: "Флаг: Ирландия"
      },
      flag_il: {
        code: "&#127470;&#127473;",
        name_en: "Flag: Israel",
        name_ru: "Флаг: Израиль"
      },
      flag_im: {
        code: "&#127470;&#127474;",
        name_en: "Flag: Isle of Man",
        name_ru: "Флаг: Остров Мэн"
      },
      flag_in: {
        code: "&#127470;&#127475;",
        name_en: "Flag: India",
        name_ru: "Флаг: Индия"
      },
      flag_io: {
        code: "&#127470;&#127476;",
        name_en: "Flag: British Indian Ocean Territory",
        name_ru: "Флаг: Британская территория в Индийском океане"
      },
      flag_iq: {
        code: "&#127470;&#127478;",
        name_en: "Flag: Iraq",
        name_ru: "Флаг: Ирак"
      },
      flag_ir: {
        code: "&#127470;&#127479;",
        name_en: "Flag: Iran",
        name_ru: "Флаг: Иран"
      },
      flag_is: {
        code: "&#127470;&#127480;",
        name_en: "Flag: Iceland",
        name_ru: "Флаг: Исландия"
      },
      flag_it: {
        code: "&#127470;&#127481;",
        name_en: "Flag: Italy",
        name_ru: "Флаг: Италия"
      },
      flag_je: {
        code: "&#127471;&#127466;",
        name_en: "Flag: Jersey",
        name_ru: "Флаг: Джерси"
      },
      flag_jm: {
        code: "&#127471;&#127474;",
        name_en: "Flag: Jamaica",
        name_ru: "Флаг: Ямайка"
      },
      flag_jo: {
        code: "&#127471;&#127476;",
        name_en: "Flag: Jordan",
        name_ru: "Флаг: Иордания"
      },
      flag_jp: {
        code: "&#127471;&#127477;",
        name_en: "Flag: Japan",
        name_ru: "Флаг: Япония"
      },
      flag_ke: {
        code: "&#127472;&#127466;",
        name_en: "Flag: Kenya",
        name_ru: "Флаг: Кения"
      },
      flag_kg: {
        code: "&#127472;&#127468;",
        name_en: "Flag: Kyrgyzstan",
        name_ru: "Флаг: Киргизия (Кыргызстан)"
      },
      flag_kh: {
        code: "&#127472;&#127469;",
        name_en: "Flag: Cambodia",
        name_ru: "Флаг: Камбоджа"
      },
      flag_ki: {
        code: "&#127472;&#127470;",
        name_en: "Flag: Kiribati",
        name_ru: "Флаг: Кирибати"
      },
      flag_km: {
        code: "&#127472;&#127474;",
        name_en: "Flag: Comoros",
        name_ru: "Флаг: Коморы"
      },
      flag_kn: {
        code: "&#127472;&#127475;",
        name_en: "Flag: St. Kitts & Nevis",
        name_ru: "Флаг: Сент-Китс и Невис"
      },
      flag_kp: {
        code: "&#127472;&#127477;",
        name_en: "Flag: North Korea",
        name_ru: "Флаг: Северная Корея"
      },
      flag_kr: {
        code: "&#127472;&#127479;",
        name_en: "Flag: South Korea",
        name_ru: "Флаг: Южная Корея"
      },
      flag_kw: {
        code: "&#127472;&#127484;",
        name_en: "Flag: Kuwait",
        name_ru: "Флаг: Кувейт"
      },
      flag_ky: {
        code: "&#127472;&#127486;",
        name_en: "Flag: Cayman Islands",
        name_ru: "Флаг: Острова Кайман"
      },
      flag_kz: {
        code: "&#127472;&#127487;",
        name_en: "Flag: Kazakhstan",
        name_ru: "Флаг: Казахстан"
      },
      flag_la: {
        code: "&#127473;&#127462;",
        name_en: "Flag: Laos",
        name_ru: "Флаг: Лаос"
      },
      flag_lb: {
        code: "&#127473;&#127463;",
        name_en: "Flag: Lebanon",
        name_ru: "Флаг: Ливан"
      },
      flag_lc: {
        code: "&#127473;&#127464;",
        name_en: "Flag: St. Lucia",
        name_ru: "Флаг: Сент-Люсия"
      },
      flag_li: {
        code: "&#127473;&#127470;",
        name_en: "Flag: Liechtenstein",
        name_ru: "Флаг: Лихтенштейн"
      },
      flag_lk: {
        code: "&#127473;&#127472;",
        name_en: "Flag: Sri Lanka",
        name_ru: "Флаг: Шри-Ланка"
      },
      flag_lr: {
        code: "&#127473;&#127479;",
        name_en: "Flag: Liberia",
        name_ru: "Флаг: Либерия"
      },
      flag_ls: {
        code: "&#127473;&#127480;",
        name_en: "Flag: Lesotho",
        name_ru: "Флаг: Лесото"
      },
      flag_lt: {
        code: "&#127473;&#127481;",
        name_en: "Flag: Lithuania",
        name_ru: "Флаг: Литва"
      },
      flag_lu: {
        code: "&#127473;&#127482;",
        name_en: "Flag: Luxembourg",
        name_ru: "Флаг: Люксембург"
      },
      flag_lv: {
        code: "&#127473;&#127483;",
        name_en: "Flag: Latvia",
        name_ru: "Флаг: Латвия"
      },
      flag_ly: {
        code: "&#127473;&#127486;",
        name_en: "Flag: Libya",
        name_ru: "Флаг: Ливия"
      },
      flag_ma: {
        code: "&#127474;&#127462;",
        name_en: "Flag: Morocco",
        name_ru: "Флаг: Марокко"
      },
      flag_mc: {
        code: "&#127474;&#127464;",
        name_en: "Flag: Monaco",
        name_ru: "Флаг: Монако"
      },
      flag_md: {
        code: "&#127474;&#127465;",
        name_en: "Flag: Moldova",
        name_ru: "Флаг: Молдова"
      },
      flag_me: {
        code: "&#127474;&#127466;",
        name_en: "Flag: Montenegro",
        name_ru: "Флаг: Черногория"
      },
      flag_mf: {
        code: "&#127474;&#127467;",
        name_en: "Flag: St. Martin",
        name_ru: "Флаг: Сен-Мартен"
      },
      flag_mg: {
        code: "&#127474;&#127468;",
        name_en: "Flag: Madagascar",
        name_ru: "Флаг: Мадагаскар"
      },
      flag_mh: {
        code: "&#127474;&#127469;",
        name_en: "Flag: Marshall Islands",
        name_ru: "Флаг: Маршалловы острова"
      },
      flag_mk: {
        code: "&#127474;&#127472;",
        name_en: "Flag: North Macedonia",
        name_ru: "Флаг: Северная Македония"
      },
      flag_ml: {
        code: "&#127474;&#127473;",
        name_en: "Flag: Mali",
        name_ru: "Флаг: Мали"
      },
      flag_mm: {
        code: "&#127474;&#127474;",
        name_en: "Flag: Myanmar (Burma)",
        name_ru: "Флаг: Мьянма (Бирма)"
      },
      flag_mn: {
        code: "&#127474;&#127475;",
        name_en: "Flag: Mongolia",
        name_ru: "Флаг: Монголия"
      },
      flag_mo: {
        code: "&#127474;&#127476;",
        name_en: "Flag: Macao SAR China",
        name_ru: "Флаг: Макао (САР)"
      },
      flag_mp: {
        code: "&#127474;&#127477;",
        name_en: "Flag: Northern Mariana Islands",
        name_ru: "Флаг: Северные Марианские острова"
      },
      flag_mq: {
        code: "&#127474;&#127478;",
        name_en: "Flag: Martinique",
        name_ru: "Флаг: Мартиника"
      },
      flag_mr: {
        code: "&#127474;&#127479;",
        name_en: "Flag: Mauritania",
        name_ru: "Флаг: Мавритания"
      },
      flag_ms: {
        code: "&#127474;&#127480;",
        name_en: "Flag: Montserrat",
        name_ru: "Флаг: Монтсеррат"
      },
      flag_mt: {
        code: "&#127474;&#127481;",
        name_en: "Flag: Malta",
        name_ru: "Флаг: Мальта"
      },
      flag_mu: {
        code: "&#127474;&#127482;",
        name_en: "Flag: Mauritius",
        name_ru: "Флаг: Маврикий"
      },
      flag_mv: {
        code: "&#127474;&#127483;",
        name_en: "Flag: Maldives",
        name_ru: "Флаг: Мальдивы"
      },
      flag_mw: {
        code: "&#127474;&#127484;",
        name_en: "Flag: Malawi",
        name_ru: "Флаг: Малави"
      },
      flag_mx: {
        code: "&#127474;&#127485;",
        name_en: "Flag: Mexico",
        name_ru: "Флаг: Мексика"
      },
      flag_my: {
        code: "&#127474;&#127486;",
        name_en: "Flag: Malaysia",
        name_ru: "Флаг: Малайзия"
      },
      flag_mz: {
        code: "&#127474;&#127487;",
        name_en: "Flag: Mozambique",
        name_ru: "Флаг: Мозамбик"
      },
      flag_na: {
        code: "&#127475;&#127462;",
        name_en: "Flag: Namibia",
        name_ru: "Флаг: Намибия"
      },
      flag_nc: {
        code: "&#127475;&#127464;",
        name_en: "Flag: New Caledonia",
        name_ru: "Флаг: Новая Каледония"
      },
      flag_ne: {
        code: "&#127475;&#127466;",
        name_en: "Flag: Niger",
        name_ru: "Флаг: Нигер"
      },
      flag_nf: {
        code: "&#127475;&#127467;",
        name_en: "Flag: Norfolk Island",
        name_ru: "Флаг: Остров Норфолк"
      },
      flag_ng: {
        code: "&#127475;&#127468;",
        name_en: "Flag: Nigeria",
        name_ru: "Флаг: Нигерия"
      },
      flag_ni: {
        code: "&#127475;&#127470;",
        name_en: "Flag: Nicaragua",
        name_ru: "Флаг: Никарагуа"
      },
      flag_nl: {
        code: "&#127475;&#127473;",
        name_en: "Flag: Netherlands",
        name_ru: "Флаг: Нидерланды"
      },
      flag_no: {
        code: "&#127475;&#127476;",
        name_en: "Flag: Norway",
        name_ru: "Флаг: Норвегия"
      },
      flag_np: {
        code: "&#127475;&#127477;",
        name_en: "Flag: Nepal",
        name_ru: "Флаг: Непал"
      },
      flag_nr: {
        code: "&#127475;&#127479;",
        name_en: "Flag: Nauru",
        name_ru: "Флаг: Науру"
      },
      flag_nu: {
        code: "&#127475;&#127482;",
        name_en: "Flag: Niue",
        name_ru: "Флаг: Ниуэ"
      },
      flag_nz: {
        code: "&#127475;&#127487;",
        name_en: "Flag: New Zealand",
        name_ru: "Флаг: Новая Зеландия"
      },
      flag_om: {
        code: "&#127476;&#127474;",
        name_en: "Flag: Oman",
        name_ru: "Флаг: Оман"
      },
      flag_pa: {
        code: "&#127477;&#127462;",
        name_en: "Flag: Panama",
        name_ru: "Флаг: Панама"
      },
      flag_pe: {
        code: "&#127477;&#127466;",
        name_en: "Flag: Peru",
        name_ru: "Флаг: Перу"
      },
      flag_pf: {
        code: "&#127477;&#127467;",
        name_en: "Flag: French Polynesia",
        name_ru: "Флаг: Французская Полинезия"
      },
      flag_pg: {
        code: "&#127477;&#127468;",
        name_en: "Flag: Papua New Guinea",
        name_ru: "Флаг: Папуа — Новая Гвинея"
      },
      flag_ph: {
        code: "&#127477;&#127469;",
        name_en: "Flag: Philippines",
        name_ru: "Флаг: Филиппины"
      },
      flag_pk: {
        code: "&#127477;&#127472;",
        name_en: "Flag: Pakistan",
        name_ru: "Флаг: Пакистан"
      },
      flag_pl: {
        code: "&#127477;&#127473;",
        name_en: "Flag: Poland",
        name_ru: "Флаг: Польша"
      },
      flag_pm: {
        code: "&#127477;&#127474;",
        name_en: "Flag: St. Pierre & Miquelon",
        name_ru: "Флаг: Сен-Пьер и Микелон"
      },
      flag_pn: {
        code: "&#127477;&#127475;",
        name_en: "Flag: Pitcairn Islands",
        name_ru: "Флаг: Острова Питкэрн"
      },
      flag_pr: {
        code: "&#127477;&#127479;",
        name_en: "Flag: Puerto Rico",
        name_ru: "Флаг: Пуэрто-Рико"
      },
      flag_ps: {
        code: "&#127477;&#127480;",
        name_en: "Flag: Palestine",
        name_ru: "Флаг: Палестина"
      },
      flag_pt: {
        code: "&#127477;&#127481;",
        name_en: "Flag: Portugal",
        name_ru: "Флаг: Португалия"
      },
      flag_pw: {
        code: "&#127477;&#127484;",
        name_en: "Flag: Palau",
        name_ru: "Флаг: Палау"
      },
      flag_py: {
        code: "&#127477;&#127486;",
        name_en: "Flag: Paraguay",
        name_ru: "Флаг: Парагвай"
      },
      flag_qa: {
        code: "&#127478;&#127462;",
        name_en: "Flag: Qatar",
        name_ru: "Флаг: Катар"
      },
      flag_re: {
        code: "&#127479;&#127466;",
        name_en: "Flag: Réunion",
        name_ru: "Флаг: Реюньон"
      },
      flag_ro: {
        code: "&#127479;&#127476;",
        name_en: "Flag: Romania",
        name_ru: "Флаг: Румыния"
      },
      flag_rs: {
        code: "&#127479;&#127480;",
        name_en: "Flag: Serbia",
        name_ru: "Флаг: Сербия"
      },
      flag_ru: {
        code: "&#127479;&#127482;",
        name_en: "Flag: Russia",
        name_ru: "Флаг: Россия"
      },
      flag_rw: {
        code: "&#127479;&#127484;",
        name_en: "Flag: Rwanda",
        name_ru: "Флаг: Руанда"
      },
      flag_sa: {
        code: "&#127480;&#127462;",
        name_en: "Flag: Saudi Arabia",
        name_ru: "Флаг: Саудовская Аравия"
      },
      flag_sb: {
        code: "&#127480;&#127463;",
        name_en: "Flag: Solomon Islands",
        name_ru: "Флаг: Соломоновы Острова"
      },
      flag_sc: {
        code: "&#127480;&#127464;",
        name_en: "Flag: Seychelles",
        name_ru: "Флаг: Сейшелы"
      },
      flag_sd: {
        code: "&#127480;&#127465;",
        name_en: "Flag: Sudan",
        name_ru: "Флаг: Судан"
      },
      flag_se: {
        code: "&#127480;&#127466;",
        name_en: "Flag: Sweden",
        name_ru: "Флаг: Швеция"
      },
      flag_sg: {
        code: "&#127480;&#127468;",
        name_en: "Flag: Singapore",
        name_ru: "Флаг: Сингапур"
      },
      flag_sh: {
        code: "&#127480;&#127469;",
        name_en: "Flag: St. Helena",
        name_ru: "Флаг: Остров Святой Елены"
      },
      flag_si: {
        code: "&#127480;&#127470;",
        name_en: "Flag: Slovenia",
        name_ru: "Флаг: Словения"
      },
      flag_sj: {
        code: "&#127480;&#127471;",
        name_en: "Flag: Svalbard & Jan Mayen",
        name_ru: "Флаг: Шпицберген и Ян-Майен"
      },
      flag_sk: {
        code: "&#127480;&#127472;",
        name_en: "Flag: Slovakia",
        name_ru: "Флаг: Словакия"
      },
      flag_sl: {
        code: "&#127480;&#127473;",
        name_en: "Flag: Sierra Leone",
        name_ru: "Флаг: Сьерра-Леоне"
      },
      flag_sm: {
        code: "&#127480;&#127474;",
        name_en: "Flag: San Marino",
        name_ru: "Флаг: Сан-Марино"
      },
      flag_sn: {
        code: "&#127480;&#127475;",
        name_en: "Flag: Senegal",
        name_ru: "Флаг: Сенегал"
      },
      flag_so: {
        code: "&#127480;&#127476;",
        name_en: "Flag: Somalia",
        name_ru: "Флаг: Сомали"
      },
      flag_sr: {
        code: "&#127480;&#127479;",
        name_en: "Flag: Suriname",
        name_ru: "Флаг: Суринам"
      },
      flag_ss: {
        code: "&#127480;&#127480;",
        name_en: "Flag: South Sudan",
        name_ru: "Флаг: Южный Судан"
      },
      flag_st: {
        code: "&#127480;&#127481;",
        name_en: "Flag: São Tomé & Príncipe",
        name_ru: "Флаг: Сан-Томе и Принсипи"
      },
      flag_sv: {
        code: "&#127480;&#127483;",
        name_en: "Flag: El Salvador",
        name_ru: "Флаг: Сальвадор"
      },
      flag_sx: {
        code: "&#127480;&#127485;",
        name_en: "Flag: Sint Maarten",
        name_ru: "Флаг: Синт-Мартен"
      },
      flag_sy: {
        code: "&#127480;&#127486;",
        name_en: "Flag: Syria",
        name_ru: "Флаг: Сирия"
      },
      flag_sz: {
        code: "&#127480;&#127487;",
        name_en: "Flag: Eswatini",
        name_ru: "Флаг: Эсватини"
      },
      flag_ta: {
        code: "&#127481;&#127462;",
        name_en: "Flag: Tristan da Cunha",
        name_ru: "Флаг: Тристан-да-Кунья"
      },
      flag_tc: {
        code: "&#127481;&#127464;",
        name_en: "Flag: Turks & Caicos Islands",
        name_ru: "Флаг: Теркс и Кайкос"
      },
      flag_td: {
        code: "&#127481;&#127465;",
        name_en: "Flag: Chad",
        name_ru: "Флаг: Чад"
      },
      flag_tf: {
        code: "&#127481;&#127467;",
        name_en: "Flag: French Southern Territories",
        name_ru: "Флаг: Французские Южные Территории"
      },
      flag_tg: {
        code: "&#127481;&#127468;",
        name_en: "Flag: Togo",
        name_ru: "Флаг: Того"
      },
      flag_th: {
        code: "&#127481;&#127469;",
        name_en: "Flag: Thailand",
        name_ru: "Флаг: Таиланд"
      },
      flag_tj: {
        code: "&#127481;&#127471;",
        name_en: "Flag: Tajikistan",
        name_ru: "Флаг: Таджикистан"
      },
      flag_tk: {
        code: "&#127481;&#127472;",
        name_en: "Flag: Tokelau",
        name_ru: "Флаг: Токелау"
      },
      flag_tl: {
        code: "&#127481;&#127473;",
        name_en: "Flag: Timor-Leste",
        name_ru: "Флаг: Восточный Тимор"
      },
      flag_tm: {
        code: "&#127481;&#127474;",
        name_en: "Flag: Turkmenistan",
        name_ru: "Флаг: Туркменистан"
      },
      flag_tn: {
        code: "&#127481;&#127475;",
        name_en: "Flag: Tunisia",
        name_ru: "Флаг: Тунис"
      },
      flag_to: {
        code: "&#127481;&#127476;",
        name_en: "Flag: Tonga",
        name_ru: "Флаг: Тонга"
      },
      flag_tr: {
        code: "&#127481;&#127479;",
        name_en: "Flag: Turkey",
        name_ru: "Флаг: Турция"
      },
      flag_tt: {
        code: "&#127481;&#127481;",
        name_en: "Flag: Trinidad & Tobago",
        name_ru: "Флаг: Тринидад и Тобаго"
      },
      flag_tv: {
        code: "&#127481;&#127483;",
        name_en: "Flag: Tuvalu",
        name_ru: "Флаг: Тувалу"
      },
      flag_tw: {
        code: "&#127481;&#127484;",
        name_en: "Flag: Taiwan",
        name_ru: "Флаг: Тайвань"
      },
      flag_tz: {
        code: "&#127481;&#127487;",
        name_en: "Flag: Tanzania",
        name_ru: "Флаг: Танзания"
      },
      flag_ua: {
        code: "&#127482;&#127462;",
        name_en: "Flag: Ukraine",
        name_ru: "Флаг: Украина"
      },
      flag_ug: {
        code: "&#127482;&#127468;",
        name_en: "Flag: Uganda",
        name_ru: "Флаг: Уганда"
      },
      flag_um: {
        code: "&#127482;&#127474;",
        name_en: "Flag: U.S. Outlying Islands",
        name_ru: "Флаг: Внешние малые о-ва США"
      },
      flag_un: {
        code: "&#127482;&#127475;",
        name_en: "Flag: United Nations",
        name_ru: "Флаг: ООН"
      },
      flag_us: {
        code: "&#127482;&#127480;",
        name_en: "Flag: United States",
        name_ru: "Флаг: США"
      },
      flag_uy: {
        code: "&#127482;&#127486;",
        name_en: "Flag: Uruguay",
        name_ru: "Флаг: Уругвай"
      },
      flag_uz: {
        code: "&#127482;&#127487;",
        name_en: "Flag: Uzbekistan",
        name_ru: "Флаг: Узбекистан"
      },
      flag_va: {
        code: "&#127483;&#127462;",
        name_en: "Flag: Vatican City",
        name_ru: "Флаг: Ватикан"
      },
      flag_vc: {
        code: "&#127483;&#127464;",
        name_en: "Flag: St. Vincent & Grenadines",
        name_ru: "Флаг: Сент-Винсент и Гренадины"
      },
      flag_ve: {
        code: "&#127483;&#127466;",
        name_en: "Flag: Venezuela",
        name_ru: "Флаг: Венесуэла"
      },
      flag_vg: {
        code: "&#127483;&#127468;",
        name_en: "Flag: British Virgin Islands",
        name_ru: "Флаг: Британские Виргинские о-ва"
      },
      flag_vi: {
        code: "&#127483;&#127470;",
        name_en: "Flag: U.S. Virgin Islands",
        name_ru: "Флаг: Американские Виргинские о-ва"
      },
      flag_vn: {
        code: "&#127483;&#127475;",
        name_en: "Flag: Vietnam",
        name_ru: "Флаг: Вьетнам"
      },
      flag_vu: {
        code: "&#127483;&#127482;",
        name_en: "Flag: Vanuatu",
        name_ru: "Флаг: Вануату"
      },
      flag_wf: {
        code: "&#127484;&#127467;",
        name_en: "Flag: Wallis & Futuna",
        name_ru: "Флаг: Уоллис и Футуна"
      },
      flag_ws: {
        code: "&#127484;&#127480;",
        name_en: "Flag: Samoa",
        name_ru: "Флаг: Самоа"
      },
      flag_xk: {
        code: "&#127485;&#127472;",
        name_en: "Flag: Kosovo",
        name_ru: "Флаг: Косово"
      },
      flag_ye: {
        code: "&#127486;&#127466;",
        name_en: "Flag: Yemen",
        name_ru: "Флаг: Йемен"
      },
      flag_yt: {
        code: "&#127486;&#127481;",
        name_en: "Flag: Mayotte",
        name_ru: "Флаг: Майотта"
      },
      flag_za: {
        code: "&#127487;&#127462;",
        name_en: "Flag: South Africa",
        name_ru: "Флаг: ЮАР"
      },
      flag_zm: {
        code: "&#127487;&#127474;",
        name_en: "Flag: Zambia",
        name_ru: "Флаг: Замбия"
      },
      flag_zw: {
        code: "&#127487;&#127484;",
        name_en: "Flag: Zimbabwe",
        name_ru: "Флаг: Зимбабве"
      },
    
      // Дополнительные региональные флаги (England, Scotland, Wales)
      england_flag: {
        code: "&#127988;&#917607;&#917602;&#917605;&#917614;&#917607;&#917631;",
        name_en: "Flag: England",
        name_ru: "Флаг: Англия"
      },
      scotland_flag: {
        code: "&#127988;&#917607;&#917602;&#917619;&#917603;&#917620;&#917631;",
        name_en: "Flag: Scotland",
        name_ru: "Флаг: Шотландия"
      },
      wales_flag: {
        code: "&#127988;&#917607;&#917602;&#917623;&#917612;&#917619;&#917631;",
        name_en: "Flag: Wales",
        name_ru: "Флаг: Уэльс"
      }
    }
  }
};

const emoji={};
for (const key in emojiGroups) {
  for (const key2 in emojiGroups[key].values) {
    let strM=emojiGroups[key].values[key2].code.split(';');
    strM.pop();
    strM=strM.map(el=>parseInt(el.substring(2),10));
    emoji[String.fromCodePoint(...strM)]=true;
  }   
}

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={};
    if ((typeof params==='object') && (typeof params['groupId']==='number') && 
        ((typeof params['react']==='string') && (params['react'].length<10) && (emoji.hasOwnProperty(params['react'])))
        && (typeof authKey==='string')
        && (typeof params['edit']==='number')        
       ) 
    {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[params['react'],params['groupId'],params['edit']],
            //проверяем принадлежность к группе перед добавлением сообщения
            sql:`WITH upd_msg AS (
                  UPDATE chat_msgs
                  SET reacts = NULLIF(
                      CASE
                          -- (1) Если ключа нет или reacts NULL
                          WHEN NOT (COALESCE(reacts, '{}'::jsonb) ? $1) THEN  -- Закрывающая скобка добавлена
                              COALESCE(reacts, '{}'::jsonb) || 
                              jsonb_build_object($1, jsonb_build_array(${userObj.id}))
                          
                          -- (2) Если ключ есть и пользователь присутствует
                          WHEN (reacts->$1) @> jsonb_build_array(${userObj.id}) THEN
                              CASE WHEN (
                                  SELECT COUNT(*) = 0 
                                  FROM jsonb_array_elements(reacts->$1) x 
                                  WHERE x::int <> ${userObj.id}
                              ) THEN
                                  reacts - $1
                              ELSE
                                  jsonb_set(
                                      reacts, 
                                      ARRAY[$1], 
                                      (SELECT jsonb_agg(x) 
                                      FROM jsonb_array_elements(reacts->$1) x 
                                      WHERE x::int <> ${userObj.id})
                                  )
                              END
                          
                          -- (3) Если ключ есть, но пользователя нет
                          ELSE
                              jsonb_set(
                                  reacts, 
                                  ARRAY[$1], 
                                  reacts->$1 || jsonb_build_array(${userObj.id})
                              )
                      END,
                      '{}'::jsonb
                  ),
                  upddate = CURRENT_TIMESTAMP
                  WHERE chat_groups_id = $2
                    AND id = $3
                    AND stage = 1
                    AND type < 8
                    AND EXISTS (
                     SELECT 1 
                       FROM chat_groups_members gm
                       join chat_groups g
                         on g.id=gm.chat_groups_id
                        and g.status=1/*только в активные группы можно слать сообщения*/ 
                      WHERE gm.user_id = ${userObj.id} 
                       AND gm.chat_groups_id = $2
                       and (g.type=1 or gm.status in (1,6))/*только подтвержденные пользователи для групп/каналов*/
                    )
                    AND autor_id != ${userObj.id}
                    AND (EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - insdate)) / 3600) < 72
                   RETURNING upddate
               )
               SELECT gm.user_id,
                      rua.key_socket 
                 FROM chat_groups_members gm
                 JOIN chat_groups g
                   on g.id = gm.chat_groups_id
                 /*информируем только активных пользователей*/
                 JOIN rep_users_auth rua
                   on rua.user_id = gm.user_id
                  AND rua.state = true
                WHERE gm.user_id != ${userObj.id}
                  AND gm.chat_groups_id = $2
                  AND (g.type = 1 OR gm.status IN (1,6))
                  AND EXISTS (SELECT 1 FROM upd_msg)`     
          };          
          var resDB = await query.find0(context);
          if (resDB.length>0) {
            //result.users=resDB.map(el=>el.user_id);
            result.users=resDB;
            result.autorId=userObj.id;  
          }          
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
