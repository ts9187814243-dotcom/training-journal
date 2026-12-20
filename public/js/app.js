import { exerciseImages } from './exercise-images.js';
import { dashboard, icon } from './dashboard.js';
import { planCompleted, updateUpcoming } from './planner.js';
import { TRAINING_LIBRARY, planningLabels } from './catalog.js';
import { openWorkoutTools, toolLabels } from './workout-tools.js';
import { copySet, changePair, pairsFor, partnerOf, pendingPartner, scores, records } from './training.js';
import { reorderCards } from './reorder.js';
import { exerciseHistory, exerciseRest, restOptions, planFromLog, clockText, elapsedMs, workoutStats, dateOffset, kilograms, readBackup, sessionEntries, setWeight, validSession, weightValue } from './journal.js';
import { calendarStats } from './calendar.js';
import { renderCoachMessage } from './coach-renderer.js';
import { MUSCLE_GROUPS, getExerciseMuscleContributions } from './muscle-analytics.js';
import { writeCloudJournal } from './cloud-sync.js';

const formatMuscleLoadValue=value=>{const n=Number(value);return Number.isFinite(n)?n.toLocaleString('ru-RU',{maximumFractionDigits:2}):String(value??'—')};
const KEY='wlog-v1';
const defaults={language:'ru',theme:'dark',units:'kg',rest:90,notifications:false};
const ownerKey=KEY+'-owner';
function journalKey(owner){
 return owner?KEY+'-account-'+owner:KEY;
}
function readLocal(owner){
 try{
  const stored=JSON.parse(localStorage.getItem(journalKey(owner)));
  if(Array.isArray(stored?.logs)&&Array.isArray(stored.workouts))return stored;
 }catch{}
 return null;
}
function localJournal(stored){
 const {sync,...journal}=stored||{};
 return {workouts:[],logs:[],body:[],profile:{},...journal,settings:{...defaults,...journal.settings}};
}
let localOwner=null;
try{localOwner=localStorage.getItem(ownerKey)}catch{}
let S,pending,cloudVersion,lastSyncedAt;
{
 const stored=readLocal(localOwner);
 S=localJournal(stored);
 pending=Boolean(stored?.sync?.pending);
 cloudVersion=stored?.sync?.version||null;
 lastSyncedAt=stored?.sync?.lastSyncedAt||null;
}
let supabase=null,authUser=null,syncTimer=null,syncMessage='Не выполнен вход — данные пока хранятся в этом браузере.';
let revision=0,writing=false,syncConflict=false;
function setSyncMessage(message){
 syncMessage=message;
 const status=document.getElementById('cloud-status');
 if(status)status.textContent=message;
 refreshCloudSyncDetails();
}
function storeJournal(){
 try{
  const sync={owner:localOwner,pending,version:cloudVersion,lastSyncedAt};
  localStorage.setItem(journalKey(localOwner),JSON.stringify({...S,sync}));
  if(localOwner)localStorage.setItem(ownerKey,localOwner);
  document.getElementById('storage-alert').textContent='';
  return true;
 }catch{
  document.getElementById('storage-alert').textContent='Запись не сохранена. Проверь доступ к хранилищу и свободное место.';
  return false;
 }
}
function save(){
 const wasPending=pending;
 pending=Boolean(localOwner);
 if(!storeJournal()){
  pending=wasPending;
  return false;
 }
 revision++;
 if(authUser){
  clearTimeout(syncTimer);
  setSyncMessage('Сохранение…');
  syncTimer=setTimeout(syncCloudData,500);
 }else refreshCloudSyncDetails();
 return true;
}
async function syncCloudData(){
 if(writing||syncConflict||!authUser||!supabase||!pending)return;
 const owner=authUser.id;
 const version=revision;
 writing=true;
 try{
  const updated=new Date().toISOString();
  const payload={
   user_id:owner,profile:S.profile,settings:S.settings,workouts:S.workouts,
   logs:S.logs,body:S.body,updated_at:updated
  };
  // Compare-and-swap: never overwrite a cloud version changed by another device.
  const result=await writeCloudJournal(supabase,owner,cloudVersion,payload);
  if(authUser?.id!==owner)return;
  if(result.conflict){
   syncConflict=true;
   setSyncMessage('Облачный журнал изменился на другом устройстве. Локальная копия сохранена; выйди и войди снова, чтобы выбрать версию.');
   return;
  }
  cloudVersion=result.data.updated_at||updated;
  lastSyncedAt=new Date().toISOString();
  if(version===revision){
   pending=false;
   setSyncMessage('Синхронизировано с облаком');
  }else refreshCloudSyncDetails();
  storeJournal();
 }catch(error){
  if(authUser?.id===owner)setSyncMessage('Данные сохранены на устройстве. Ошибка синхронизации: '+error.message);
 }finally{
  writing=false;
  if(authUser&&pending&&(version!==revision||authUser.id!==owner))syncCloudData();
 }
}
window.addEventListener('online',syncCloudData);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&authUser&&pending){
  clearTimeout(syncTimer);
  syncCloudData();
 }
});
async function setAuthenticatedUser(user){
 const before=revision;
 const {data,error}=await supabase.from('user_data').select('*').eq('user_id',user.id).maybeSingle();
 if(error)throw error;
 if(before!==revision)throw new Error('Журнал изменился во время входа. Локальные данные сохранены. Повтори вход.');
 const sameUser=localOwner===user.id;
 const stored=readLocal(user.id);
 let resume=Boolean(stored?.sync?.pending);
 const previousVersion=stored?.sync?.version;
 if(resume&&data&&data.updated_at!==previousVersion&&Date.parse(data.updated_at)!==Date.parse(previousVersion)){
  const useCloud=confirm('На другом устройстве журнал изменился. Скачать локальную копию и открыть облачную версию? При отмене синхронизация будет приостановлена.');
  if(!useCloud)throw new Error('Синхронизация приостановлена. Для выбора версии повтори вход.');
  downloadBackup(localJournal(stored));
  resume=false;
 }
 clearTimeout(syncTimer);
 lastSyncedAt=stored?.sync?.lastSyncedAt||null;
 if(data&&!resume){
  S={
   workouts:Array.isArray(data.workouts)?data.workouts:[],
   logs:Array.isArray(data.logs)?data.logs:[],
   body:Array.isArray(data.body)?data.body:[],
   profile:data.profile||{},settings:{...defaults,...data.settings}
  };
  cloudVersion=data.updated_at;
  lastSyncedAt=new Date().toISOString();
 }else{
  S=localJournal(stored||readLocal(null));
  cloudVersion=previousVersion||null;
 }
 localOwner=user.id;
 authUser=user;
 syncConflict=false;
 pending=!data||resume;
 setSyncMessage(pending?'Сохранение…':'Данные загружены из облака');
 storeJournal();
 if(!sameUser){
  sess=restoreSession();
  draft=null;
  CH.msgs=[];
  cDraft='';
 }
 applyTheme();
 render();
 if(pending)syncCloudData();
}
function signedOut(){
 revision++;
 clearTimeout(syncTimer);
 authUser=null;
 syncConflict=false;
 localOwner=null;
 pending=false;
 cloudVersion=null;
 lastSyncedAt=null;
 try{localStorage.removeItem(ownerKey)}catch{}
 S=localJournal(readLocal(null));
 sess=restoreSession();
 draft=null;
 CH.msgs=[];
 cDraft='';
 setSyncMessage('Вы вышли из аккаунта');
 applyTheme();
 render();
}
async function initSupabase(){
 try{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2');
  supabase=createClient('https://wxpvlphfblxvijwrwtjm.supabase.co','sb_publishable_7KUM95G01M7mrWng3EoSUA_hbW6vRSg');
  const {data,error}=await supabase.auth.getSession();
  if(error)throw error;
  supabase.auth.onAuthStateChange(event=>{
   if(event==='SIGNED_OUT')signedOut();
  });
  if(data.session?.user)await setAuthenticatedUser(data.session.user);
  else if(localOwner)signedOut();
 }catch(error){
  syncMessage=supabase?error.message:'Облако недоступно. Журнал работает на устройстве. Для входа проверь подключение и обнови страницу.';
  const status=document.getElementById('auth-status');
  if(status)status.textContent=syncMessage;
 }
}
async function authAction(mode,email,password){
 const status=document.getElementById('auth-status');
 if(!supabase){
  if(status)status.textContent='Сервис входа недоступен. Проверь подключение и перезагрузи страницу.';
  return;
 }
 if(status)status.textContent='Выполняется…';
 let result;
 try{
  result=mode==='signup'
   ?await supabase.auth.signUp({email,password})
   :await supabase.auth.signInWithPassword({email,password});
 }catch{
  if(status)status.textContent='Не удалось подключиться. Попробуй ещё раз.';
  return;
 }
 if(result.error){
  if(status){
   const lang=S.settings?.language||'ru';
   const invalidCredentials={
    ru:'Неверный адрес электронной почты или пароль.',
    en:'Incorrect email address or password.',
    de:'Falsche E-Mail-Adresse oder falsches Passwort.',
    es:'Correo electrónico o contraseña incorrectos.',
    fr:'Adresse e-mail ou mot de passe incorrect.',
    zh:'电子邮箱或密码不正确。',
    ja:'メールアドレスまたはパスワードが正しくありません。',
    hi:'ईमेल पता या पासवर्ड गलत है।'
   };
   status.textContent=result.error.message==='Invalid login credentials'
    ?(invalidCredentials[lang]||invalidCredentials.ru)
    :result.error.message;
  }
  return;
 }
 if(result.data.session?.user){
  try{await setAuthenticatedUser(result.data.session.user)}
  catch(error){if(status)status.textContent='Ошибка загрузки данных: '+error.message}
 }else if(status){
  status.textContent='Проверь почту и подтверди регистрацию, затем войди в аккаунт.';
 }
}

const LANGS=[['ru','Русский'],['en','English'],['de','Deutsch'],['zh','中文'],['ja','日本語'],['fr','Français'],['hi','हिन्दी'],['es','Español']];
const WORDS={en:{'Планы':'Plans','Запись':'Log','Прогресс':'Progress','Тренер':'Coach','Профиль':'Profile','Настройки':'Settings','Язык':'Language','Тема оформления':'Appearance','Системная':'System','Светлая':'Light','Тёмная':'Dark','Единицы измерения':'Units','Килограммы (кг)':'Kilograms (kg)','Фунты (lb)':'Pounds (lb)','Таймер отдыха':'Rest timer','Уведомления':'Notifications','Сохранить настройки':'Save settings','Назад в профиль':'Back to profile','Редактировать':'Edit'},de:{'Планы':'Pläne','Запись':'Training','Прогресс':'Fortschritt','Тренер':'Trainer','Профиль':'Profil','Настройки':'Einstellungen','Язык':'Sprache','Тема оформления':'Darstellung','Системная':'System','Светлая':'Hell','Тёмная':'Dunkel','Единицы измерения':'Einheiten','Килограммы (кг)':'Kilogramm (kg)','Фунты (lb)':'Pfund (lb)','Таймер отдыха':'Pausentimer','Уведомления':'Mitteilungen','Назад в профиль':'Zurück zum Profil','Редактировать':'Bearbeiten'},es:{'Планы':'Planes','Запись':'Registrar','Прогресс':'Progreso','Тренер':'Entrenador','Профиль':'Perfil','Настройки':'Ajustes','Язык':'Idioma','Тема оформления':'Apariencia','Системная':'Sistema','Светлая':'Claro','Тёмная':'Oscuro','Единицы измерения':'Unidades','Килограммы (кг)':'Kilogramos (kg)','Фунты (lb)':'Libras (lb)','Таймер отдыха':'Temporizador de descanso','Уведомления':'Notificaciones','Назад в профиль':'Volver al perfil','Редактировать':'Editar'},fr:{'Планы':'Programmes','Запись':'Séance','Прогресс':'Progression','Тренер':'Coach','Профиль':'Profil','Настройки':'Paramètres','Язык':'Langue','Тема оформления':'Apparence','Системная':'Système','Светлая':'Clair','Тёмная':'Sombre','Единицы измерения':'Unités','Килограммы (кг)':'Kilogrammes (kg)','Фунты (lb)':'Livres (lb)','Таймер отдыха':'Minuteur de repos','Уведомления':'Notifications','Назад в профиль':'Retour au profil','Редактировать':'Modifier'},zh:{'Планы':'训练计划','Запись':'训练记录','Прогресс':'进度','Тренер':'教练','Профиль':'个人资料','Настройки':'设置','Язык':'语言','Тема оформления':'外观','Системная':'跟随系统','Светлая':'浅色','Тёмная':'深色','Единицы измерения':'计量单位','Килограммы (кг)':'千克 (kg)','Фунты (lb)':'磅 (lb)','Таймер отдыха':'休息计时器','Уведомления':'通知','Назад в профиль':'返回个人资料','Редактировать':'编辑'},ja:{'Планы':'トレーニング計画','Запись':'記録','Прогресс':'進捗','Тренер':'コーチ','Профиль':'プロフィール','Настройки':'設定','Язык':'言語','Тема оформления':'テーマ','Системная':'システム','Светлая':'ライト','Тёмная':'ダーク','Единицы измерения':'単位','Килограммы (кг)':'キログラム (kg)','Фунты (lb)':'ポンド (lb)','Таймер отдыха':'休憩タイマー','Уведомления':'通知','Назад в профиль':'プロフィールに戻る','Редактировать':'編集'},hi:{'Планы':'योजनाएँ','Запись':'वर्कआउट दर्ज करें','Прогресс':'प्रगति','Тренер':'ट्रेनर','Профиль':'प्रोफ़ाइल','Настройки':'सेटिंग्स','Язык':'भाषा','Тема оформления':'थीम','Системная':'सिस्टम','Светлая':'हल्की','Тёмная':'गहरी','Единицы измерения':'इकाइयाँ','Килограммы (кг)':'किलोग्राम (kg)','Фунты (lb)':'पाउंड (lb)','Таймер отдыха':'आराम टाइमर','Уведомления':'सूचनाएँ','Назад в профиль':'प्रोफ़ाइल पर वापस','Редактировать':'संपादित करें'}};
const EXTRA_WORDS={"en":{"Отключён":"Off","сек.":"sec.","Все":"All","Грудь":"Chest","Спина":"Back","Ноги":"Legs","Плечи":"Shoulders","Руки":"Arms","Пресс":"Abs","Штанга":"Barbell","Гантели":"Dumbbells","Свой вес":"Bodyweight","Тренажёр":"Machine","Блок":"Cable","Имя":"Name","Пол":"Sex","Мужской":"Male","Женский":"Female","Возраст":"Age","Рост, см":"Height, cm","Цель":"Goal","Набрать мышечную массу":"Build muscle","Похудеть":"Lose weight","Стать сильнее":"Get stronger","Развить выносливость":"Improve endurance","Поддерживать форму":"Stay fit","Опыт тренировок":"Training experience","Новичок":"Beginner","Средний":"Intermediate","Продвинутый":"Advanced","Тренировок в неделю":"Workouts per week","Не выбрано":"Not selected","Травмы и ограничения":"Injuries and limitations","Личный кабинет":"Profile","Замеры":"Measurements","Мой календарь":"My calendar","Мои тренировки":"My workouts","Новая тренировка":"New workout","Сохранить тренировку":"Save workout","Отмена":"Cancel","Начать":"Start","Удалить":"Delete","Убрать":"Remove","Выбрать из списка с картинками":"Choose from exercise list","Поиск упражнения":"Search exercises","Группа мышц":"Muscle group","Записать тренировку":"Log workout","Без плана":"Free workout","Сохранить результат":"Save result","Добавить подход":"Add set","Повторы":"Reps","Упражнение":"Exercise","Резервная копия":"Backup","Копировать":"Copy","Загрузить":"Import","Скрыть":"Hide","История":"History","Тренеру":"Ask coach","Отправить":"Send","Очистить диалог":"Clear chat","Спросите тренера":"Ask your coach"},"de":{"Отключён":"Aus","сек.":"Sek.","Все":"Alle","Грудь":"Brust","Спина":"Rücken","Ноги":"Beine","Плечи":"Schultern","Руки":"Arme","Пресс":"Bauch","Штанга":"Langhantel","Гантели":"Kurzhanteln","Свой вес":"Körpergewicht","Тренажёр":"Maschine","Блок":"Kabelzug","Имя":"Name","Пол":"Geschlecht","Мужской":"Männlich","Женский":"Weiblich","Возраст":"Alter","Рост, см":"Größe, cm","Цель":"Ziel","Набрать мышечную массу":"Muskeln aufbauen","Похудеть":"Abnehmen","Стать сильнее":"Stärker werden","Развить выносливость":"Ausdauer verbessern","Поддерживать форму":"Fit bleiben","Опыт тренировок":"Trainingserfahrung","Новичок":"Anfänger","Средний":"Mittelstufe","Продвинутый":"Fortgeschritten","Тренировок в неделю":"Trainingseinheiten pro Woche","Не выбрано":"Nicht ausgewählt","Травмы и ограничения":"Verletzungen und Einschränkungen","Личный кабинет":"Profil","Замеры":"Messwerte","Мой календарь":"Mein Kalender","Мои тренировки":"Meine Trainings","Новая тренировка":"Neues Training","Сохранить тренировку":"Training speichern","Отмена":"Abbrechen","Начать":"Starten","Удалить":"Löschen","Убрать":"Entfernen","Выбрать из списка с картинками":"Aus der Übungsliste wählen","Поиск упражнения":"Übungen suchen","Группа мышц":"Muskelgruppe","Записать тренировку":"Training eintragen","Без плана":"Freies Training","Сохранить результат":"Ergebnis speichern","Добавить подход":"Satz hinzufügen","Повторы":"Wiederholungen","Упражнение":"Übung","Резервная копия":"Sicherung","Копировать":"Kopieren","Загрузить":"Laden","Скрыть":"Ausblenden","История":"Verlauf","Тренеру":"Zum Trainer","Отправить":"Senden","Очистить диалог":"Chat leeren","Спросите тренера":"Trainer fragen"},"es":{"Отключён":"Desactivado","сек.":"s","Все":"Todos","Грудь":"Pecho","Спина":"Espalda","Ноги":"Piernas","Плечи":"Hombros","Руки":"Brazos","Пресс":"Abdominales","Штанга":"Barra","Гантели":"Mancuernas","Свой вес":"Peso corporal","Тренажёр":"Máquina","Блок":"Polea","Имя":"Nombre","Пол":"Sexo","Мужской":"Masculino","Женский":"Femenino","Возраст":"Edad","Рост, см":"Altura, cm","Цель":"Objetivo","Набрать мышечную массу":"Ganar músculo","Похудеть":"Perder peso","Стать сильнее":"Ganar fuerza","Развить выносливость":"Mejorar resistencia","Поддерживать форму":"Mantenerse en forma","Опыт тренировок":"Experiencia","Новичок":"Principiante","Средний":"Intermedio","Продвинутый":"Avanzado","Тренировок в неделю":"Entrenamientos por semana","Не выбрано":"Sin seleccionar","Травмы и ограничения":"Lesiones y limitaciones","Личный кабинет":"Perfil","Замеры":"Medidas","Мой календарь":"Mi calendario","Мои тренировки":"Mis entrenamientos","Новая тренировка":"Nuevo entrenamiento","Сохранить тренировку":"Guardar entrenamiento","Отмена":"Cancelar","Начать":"Empezar","Удалить":"Eliminar","Убрать":"Quitar","Выбрать из списка с картинками":"Elegir de la lista ilustrada","Поиск упражнения":"Buscar ejercicios","Группа мышц":"Grupo muscular","Записать тренировку":"Registrar entrenamiento","Без плана":"Entrenamiento libre","Сохранить результат":"Guardar resultado","Добавить подход":"Añadir serie","Повторы":"Repeticiones","Упражнение":"Ejercicio","Резервная копия":"Copia de seguridad","Копировать":"Copiar","Загрузить":"Cargar","Скрыть":"Ocultar","История":"Historial","Тренеру":"Al entrenador","Отправить":"Enviar","Очистить диалог":"Borrar conversación","Спросите тренера":"Pregunta al entrenador"},"fr":{"Отключён":"Désactivé","сек.":"s","Все":"Tous","Грудь":"Poitrine","Спина":"Dos","Ноги":"Jambes","Плечи":"Épaules","Руки":"Bras","Пресс":"Abdominaux","Штанга":"Barre","Гантели":"Haltères","Свой вес":"Poids du corps","Тренажёр":"Machine","Блок":"Poulie","Имя":"Nom","Пол":"Sexe","Мужской":"Homme","Женский":"Femme","Возраст":"Âge","Рост, см":"Taille, cm","Цель":"Objectif","Набрать мышечную массу":"Prendre du muscle","Похудеть":"Perdre du poids","Стать сильнее":"Devenir plus fort","Развить выносливость":"Améliorer l’endurance","Поддерживать форму":"Garder la forme","Опыт тренировок":"Expérience","Новичок":"Débutant","Средний":"Intermédiaire","Продвинутый":"Avancé","Тренировок в неделю":"Séances par semaine","Не выбрано":"Non sélectionné","Травмы и ограничения":"Blessures et restrictions","Личный кабинет":"Profil","Замеры":"Mensurations","Мой календарь":"Mon calendrier","Мои тренировки":"Mes entraînements","Новая тренировка":"Nouvel entraînement","Сохранить тренировку":"Enregistrer la séance","Отмена":"Annuler","Начать":"Commencer","Удалить":"Supprimer","Убрать":"Retirer","Выбрать из списка с картинками":"Choisir dans la liste illustrée","Поиск упражнения":"Rechercher des exercices","Группа мышц":"Groupe musculaire","Записать тренировку":"Enregistrer la séance","Без плана":"Séance libre","Сохранить результат":"Enregistrer le résultat","Добавить подход":"Ajouter une série","Повторы":"Répétitions","Упражнение":"Exercice","Резервная копия":"Sauvegarde","Копировать":"Copier","Загрузить":"Charger","Скрыть":"Masquer","История":"Historique","Тренеру":"Au coach","Отправить":"Envoyer","Очистить диалог":"Effacer la discussion","Спросите тренера":"Demandez au coach"},"zh":{"Отключён":"关闭","сек.":"秒","Все":"全部","Грудь":"胸部","Спина":"背部","Ноги":"腿部","Плечи":"肩部","Руки":"手臂","Пресс":"腹肌","Штанга":"杠铃","Гантели":"哑铃","Свой вес":"自重","Тренажёр":"器械","Блок":"绳索","Имя":"姓名","Пол":"性别","Мужской":"男","Женский":"女","Возраст":"年龄","Рост, см":"身高，厘米","Цель":"目标","Набрать мышечную массу":"增肌","Похудеть":"减脂","Стать сильнее":"增强力量","Развить выносливость":"提高耐力","Поддерживать форму":"保持体形","Опыт тренировок":"训练经验","Новичок":"初学者","Средний":"中级","Продвинутый":"高级","Тренировок в неделю":"每周训练次数","Не выбрано":"未选择","Травмы и ограничения":"伤病与限制","Личный кабинет":"个人中心","Замеры":"身体测量","Мой календарь":"我的日历","Мои тренировки":"我的训练","Новая тренировка":"新训练","Сохранить тренировку":"保存训练","Отмена":"取消","Начать":"开始","Удалить":"删除","Убрать":"移除","Выбрать из списка с картинками":"从图示列表选择","Поиск упражнения":"搜索动作","Группа мышц":"肌肉群","Записать тренировку":"记录训练","Без плана":"自由训练","Сохранить результат":"保存结果","Добавить подход":"添加一组","Повторы":"次数","Упражнение":"动作","Резервная копия":"备份","Копировать":"复制","Загрузить":"导入","Скрыть":"隐藏","История":"历史记录","Тренеру":"询问教练","Отправить":"发送","Очистить диалог":"清空对话","Спросите тренера":"询问教练"},"ja":{"Отключён":"オフ","сек.":"秒","Все":"すべて","Грудь":"胸","Спина":"背中","Ноги":"脚","Плечи":"肩","Руки":"腕","Пресс":"腹筋","Штанга":"バーベル","Гантели":"ダンベル","Свой вес":"自重","Тренажёр":"マシン","Блок":"ケーブル","Имя":"名前","Пол":"性別","Мужской":"男性","Женский":"女性","Возраст":"年齢","Рост, см":"身長 cm","Цель":"目標","Набрать мышечную массу":"筋肉を増やす","Похудеть":"減量","Стать сильнее":"筋力向上","Развить выносливость":"持久力向上","Поддерживать форму":"体型維持","Опыт тренировок":"トレーニング経験","Новичок":"初心者","Средний":"中級","Продвинутый":"上級","Тренировок в неделю":"週のトレーニング回数","Не выбрано":"未選択","Травмы и ограничения":"けが・制限","Личный кабинет":"プロフィール","Замеры":"測定値","Мой календарь":"カレンダー","Мои тренировки":"トレーニング","Новая тренировка":"新しいトレーニング","Сохранить тренировку":"トレーニングを保存","Отмена":"キャンセル","Начать":"開始","Удалить":"削除","Убрать":"削除","Выбрать из списка с картинками":"画像付きリストから選択","Поиск упражнения":"種目を検索","Группа мышц":"筋肉グループ","Записать тренировку":"記録する","Без плана":"フリートレーニング","Сохранить результат":"結果を保存","Добавить подход":"セットを追加","Повторы":"回数","Упражнение":"種目","Резервная копия":"バックアップ","Копировать":"コピー","Загрузить":"読み込む","Скрыть":"非表示","История":"履歴","Тренеру":"コーチへ","Отправить":"送信","Очистить диалог":"会話を消去","Спросите тренера":"コーチに質問"},"hi":{"Отключён":"बंद","сек.":"सेकंड","Все":"सभी","Грудь":"छाती","Спина":"पीठ","Ноги":"पैर","Плечи":"कंधे","Руки":"बाँहें","Пресс":"पेट","Штанга":"बारबेल","Гантели":"डम्बल","Свой вес":"शरीर का वजन","Тренажёр":"मशीन","Блок":"केबल","Имя":"नाम","Пол":"लिंग","Мужской":"पुरुष","Женский":"महिला","Возраст":"आयु","Рост, см":"ऊँचाई, सेमी","Цель":"लक्ष्य","Набрать мышечную массу":"मांसपेशियाँ बढ़ाएँ","Похудеть":"वजन घटाएँ","Стать сильнее":"ताकत बढ़ाएँ","Развить выносливость":"सहनशक्ति बढ़ाएँ","Поддерживать форму":"फिट रहें","Опыт тренировок":"प्रशिक्षण अनुभव","Новичок":"शुरुआती","Средний":"मध्यम","Продвинутый":"उन्नत","Тренировок в неделю":"प्रति सप्ताह वर्कआउट","Не выбрано":"चयन नहीं किया","Травмы и ограничения":"चोट और सीमाएँ","Личный кабинет":"प्रोफ़ाइल","Замеры":"माप","Мой календарь":"मेरा कैलेंडर","Мои тренировки":"मेरे वर्कआउट","Новая тренировка":"नया वर्कआउट","Сохранить тренировку":"वर्कआउट सहेजें","Отмена":"रद्द करें","Начать":"शुरू करें","Удалить":"हटाएँ","Убрать":"हटाएँ","Выбрать из списка с картинками":"चित्रों वाली सूची से चुनें","Поиск упражнения":"व्यायाम खोजें","Группа мышц":"मांसपेशी समूह","Записать тренировку":"वर्कआउट दर्ज करें","Без плана":"मुक्त वर्कआउट","Сохранить результат":"परिणाम सहेजें","Добавить подход":"सेट जोड़ें","Повторы":"दोहराव","Упражнение":"व्यायाम","Резервная копия":"बैकअप","Копировать":"कॉपी करें","Загрузить":"लोड करें","Скрыть":"छिपाएँ","История":"इतिहास","Тренеру":"ट्रेनर से पूछें","Отправить":"भेजें","Очистить диалог":"चैट साफ़ करें","Спросите тренера":"ट्रेनर से पूछें"}};
Object.keys(EXTRA_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),EXTRA_WORDS[k]));
const COMPLETE_WORDS={"en":{"Журнал тренировок":"Workout Journal","Журнал":"Workout","тренировок":"Journal","Мой календарь":"My calendar","Мои тренировки":"My workouts","Составить тренировку":"Create workout","Пока пусто. Составьте первую тренировку: название и список упражнений.":"Nothing here yet. Create your first workout by adding a name and exercises.","Пока пусто.":"Nothing here yet.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Choose a workout. Sets will be prefilled from your previous session.","Сначала составьте тренировку, либо запишите свободную.":"Create a workout first, or log a free workout.","Свободная тренировка":"Free workout","Добавить упражнение":"Add exercise","Отдых":"Rest","мин":"min","с":"s","Вес,":"Weight,","Повторы":"Reps","Добавить подход":"Add set","Убрать":"Remove","Удалить подход":"Remove set","Сохранить результат":"Save result","Завершить тренировку":"Finish workout","Записать тренировку":"Log workout","Здесь появятся рекорды и графики после первой записанной тренировки.":"Records and charts will appear here after your first logged workout.","Рекорд веса":"Weight record","Рекорд повторов":"Rep record","Расчётный максимум на 1 раз":"Estimated one-rep max","Объём за всё время":"Total volume","Тренировок с ним":"Sessions with this exercise","История":"History","Тренеру":"Ask coach","Удалить эту тренировку из журнала?":"Delete this workout from the journal?","расчётный максимум":"estimated max","повторы":"reps","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"The coach sees your profile, body weight, plans and recent workouts when you send a message. This is not medical advice.","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"The AI coach requires the server settings OPENAI_API_KEY and OPENAI_MODEL.","Проанализируй мой прогресс":"Analyze my progress","Составь план на неделю":"Create a weekly plan","Какие веса взять в следующий раз?":"What weights should I use next time?","Чего не хватает в моих тренировках?":"What is missing from my workouts?","Думаю…":"Thinking…","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Data is stored only in this browser. The AI coach receives it only when you send a message.","Вес тела:":"Body weight:","Вес тела записывается во вкладке «Прогресс».":"Body weight is recorded in the Progress tab.","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"A notification is sent when the rest timer ends while the browser is open. Your browser must support notifications.","Ничего не нашлось. Введите своё название в поле выше.":"No results. Enter a custom name above.","Выбрать из списка с картинками":"Choose from illustrated list","Поиск упражнения":"Search exercises","Группа мышц":"Muscle group","Добавьте упражнения в том порядке, в каком будете их делать.":"Add exercises in the order you plan to do them.","Введите название и добавьте хотя бы одно упражнение.":"Enter a name and add at least one exercise.","Название, например «Грудь и трицепс»":"Name, e.g. “Chest and triceps”","Например, жим лёжа":"E.g. bench press","К тренировкам":"To workouts","Без плана":"No plan","Спросить тренера":"Ask coach","Спросите тренера":"Ask your coach","Отправить":"Send","Скопировать":"Copy","Открыть":"Open","Очистить диалог":"Clear chat","Имя":"Name","Пол":"Sex","Возраст":"Age","Рост, см":"Height, cm","Цель":"Goal","Опыт тренировок":"Training experience","Тренировок в неделю":"Workouts per week","Травмы и ограничения":"Injuries and limitations","Талия, см":"Waist, cm","Грудь, см":"Chest, cm","Бёдра, см":"Hips, cm","Бицепс, см":"Biceps, cm","Вес тела":"Body weight","Дата":"Date","Сегодня тренировок ещё нет.":"No workouts today yet.","В этот день тренировок нет.":"No workouts on this day.","Профиль":"Profile","Настройки":"Settings","Прогресс":"Progress","Запись":"Log","Планы":"Plans","Тренер":"Coach","Личный кабинет":"Profile","Замеры":"Measurements","Редактировать тренировку":"Edit workout","Новая тренировка":"New workout","Сохранить тренировку":"Save workout","Редактировать":"Edit","Начать":"Start","Удалить":"Delete","Отмена":"Cancel","Добавить":"Add","Скрыть":"Hide","Загрузить":"Import","Копировать":"Copy","Резервная копия":"Backup","Не выбрано":"Not selected","Все":"All","Отключён":"Off","сек.":"sec."},"de":{"Журнал тренировок":"Trainingstagebuch","Мой календарь":"Mein Kalender","Мои тренировки":"Meine Trainings","Составить тренировку":"Training erstellen","Пока пусто. Составьте первую тренировку: название и список упражнений.":"Noch leer. Erstellen Sie Ihr erstes Training mit Name und Übungen.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Wählen Sie ein Training. Sätze werden vom letzten Mal übernommen.","Сначала составьте тренировку, либо запишите свободную.":"Erstellen Sie zuerst ein Training oder protokollieren Sie ein freies Training.","Свободная тренировка":"Freies Training","Добавить упражнение":"Übung hinzufügen","Отдых":"Pause","мин":"Min.","с":"Sek.","Вес,":"Gewicht,","Повторы":"Wiederholungen","Добавить подход":"Satz hinzufügen","Убрать":"Entfernen","Удалить подход":"Satz löschen","Здесь появятся рекорды и графики после первой записанной тренировки.":"Rekorde und Diagramme erscheinen nach dem ersten Training.","Рекорд веса":"Gewichtsrekord","Рекорд повторов":"Wiederholungsrekord","Расчётный максимум на 1 раз":"Geschätztes 1RM","Объём за всё время":"Gesamtvolumen","Тренировок с ним":"Einheiten mit dieser Übung","История":"Verlauf","Тренеру":"Zum Trainer","Удалить эту тренировку из журнала?":"Dieses Training aus dem Protokoll löschen?","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"Der Trainer sieht Ihr Profil, Körpergewicht, Pläne und letzte Trainings, wenn Sie eine Nachricht senden. Keine medizinische Beratung.","Думаю…":"Denke nach…","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Daten werden nur in diesem Browser gespeichert. Der KI-Trainer erhält sie nur beim Senden einer Nachricht.","Вес тела:":"Körpergewicht:","Дата":"Datum","Сегодня тренировок ещё нет.":"Heute noch kein Training.","В этот день тренировок нет.":"An diesem Tag kein Training.","Профиль":"Profil","Настройки":"Einstellungen","Прогресс":"Fortschritt","Запись":"Training","Планы":"Pläne","Тренер":"Trainer","Личный кабинет":"Profil","Замеры":"Messwerte","Редактировать тренировку":"Training bearbeiten","Новая тренировка":"Neues Training","Сохранить тренировку":"Training speichern","Редактировать":"Bearbeiten","Начать":"Starten","Удалить":"Löschen","Отмена":"Abbrechen","Добавить":"Hinzufügen","Скрыть":"Ausblenden","Загрузить":"Importieren","Копировать":"Kopieren","Резервная копия":"Sicherung","Не выбрано":"Nicht ausgewählt","Все":"Alle","Отключён":"Aus","сек.":"Sek."},"es":{"Журнал тренировок":"Diario de entrenamiento","Мой календарь":"Mi calendario","Мои тренировки":"Mis entrenamientos","Составить тренировку":"Crear entrenamiento","Пока пусто. Составьте первую тренировку: название и список упражнений.":"Aún está vacío. Crea tu primer entrenamiento con un nombre y ejercicios.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Elige un entrenamiento. Las series se rellenarán con la sesión anterior.","Сначала составьте тренировку, либо запишите свободную.":"Primero crea un entrenamiento o registra uno libre.","Свободная тренировка":"Entrenamiento libre","Добавить упражнение":"Añadir ejercicio","Отдых":"Descanso","мин":"min","с":"s","Вес,":"Peso,","Повторы":"Repeticiones","Добавить подход":"Añadir serie","Убрать":"Quitar","Удалить подход":"Eliminar serie","Здесь появятся рекорды и графики после первой записанной тренировки.":"Los récords y gráficos aparecerán después del primer entrenamiento.","Рекорд веса":"Récord de peso","Рекорд повторов":"Récord de repeticiones","Расчётный максимум на 1 раз":"Máximo estimado de una repetición","Объём за всё время":"Volumen total","Тренировок с ним":"Sesiones con este ejercicio","История":"Historial","Тренеру":"Al entrenador","Удалить эту тренировку из журнала?":"¿Eliminar este entrenamiento del diario?","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"El entrenador ve tu perfil, peso, planes y entrenamientos recientes cuando envías un mensaje. No es asesoramiento médico.","Думаю…":"Pensando…","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Los datos se guardan solo en este navegador. El entrenador IA solo los recibe cuando le envías un mensaje.","Вес тела:":"Peso corporal:","Дата":"Fecha","Сегодня тренировок ещё нет.":"Hoy aún no hay entrenamientos.","В этот день тренировок нет.":"No hay entrenamientos este día.","Профиль":"Perfil","Настройки":"Ajustes","Прогресс":"Progreso","Запись":"Registrar","Планы":"Planes","Тренер":"Entrenador","Личный кабинет":"Perfil","Замеры":"Medidas","Редактировать тренировку":"Editar entrenamiento","Новая тренировка":"Nuevo entrenamiento","Сохранить тренировку":"Guardar entrenamiento","Редактировать":"Editar","Начать":"Empezar","Удалить":"Eliminar","Отмена":"Cancelar","Добавить":"Añadir","Скрыть":"Ocultar","Загрузить":"Importar","Копировать":"Copiar","Резервная копия":"Copia de seguridad","Не выбрано":"Sin seleccionar","Все":"Todos","Отключён":"Desactivado","сек.":"s"},"fr":{"Журнал тренировок":"Journal d’entraînement","Мой календарь":"Mon calendrier","Мои тренировки":"Mes entraînements","Составить тренировку":"Créer une séance","Пока пусто. Составьте первую тренировку: название и список упражнений.":"C’est vide. Créez votre première séance avec un nom et des exercices.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Choisissez une séance. Les séries seront reprises de la dernière fois.","Сначала составьте тренировку, либо запишите свободную.":"Créez d’abord une séance ou enregistrez une séance libre.","Свободная тренировка":"Séance libre","Добавить упражнение":"Ajouter un exercice","Отдых":"Repos","мин":"min","с":"s","Вес,":"Poids,","Повторы":"Répétitions","Добавить подход":"Ajouter une série","Убрать":"Retirer","Удалить подход":"Supprimer la série","Здесь появятся рекорды и графики после первой записанной тренировки.":"Les records et graphiques apparaîtront après la première séance.","Рекорд веса":"Record de poids","Рекорд повторов":"Record de répétitions","Расчётный максимум на 1 раз":"Maximum estimé sur une répétition","Объём за всё время":"Volume total","Тренировок с ним":"Séances avec cet exercice","История":"Historique","Тренеру":"Au coach","Удалить эту тренировку из журнала?":"Supprimer cette séance du journal ?","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"Le coach voit votre profil, poids, programmes et séances récentes lorsque vous envoyez un message. Ceci ne constitue pas un avis médical.","Думаю…":"Réflexion…","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Les données sont stockées uniquement dans ce navigateur. Le coach IA ne les reçoit que lorsque vous lui envoyez un message.","Вес тела:":"Poids corporel :","Дата":"Date","Сегодня тренировок ещё нет.":"Aucune séance aujourd’hui.","В этот день тренировок нет.":"Aucune séance ce jour-là.","Профиль":"Profil","Настройки":"Paramètres","Прогресс":"Progression","Запись":"Séance","Планы":"Programmes","Тренер":"Coach","Личный кабинет":"Profil","Замеры":"Mensurations","Редактировать тренировку":"Modifier la séance","Новая тренировка":"Nouvelle séance","Сохранить тренировку":"Enregistrer la séance","Редактировать":"Modifier","Начать":"Commencer","Удалить":"Supprimer","Отмена":"Annuler","Добавить":"Ajouter","Скрыть":"Masquer","Загрузить":"Importer","Копировать":"Copier","Резервная копия":"Sauvegarde","Не выбрано":"Non sélectionné","Все":"Tous","Отключён":"Désactivé","сек.":"s"},"zh":{"Журнал тренировок":"训练日志","Мой календарь":"我的日历","Мои тренировки":"我的训练","Составить тренировку":"创建训练","Пока пусто. Составьте первую тренировку: название и список упражнений.":"这里还是空的。请创建第一个训练计划并添加动作。","Выберите тренировку. Подходы подставятся из прошлого раза.":"选择训练，组数将沿用上次记录。","Сначала составьте тренировку, либо запишите свободную.":"请先创建训练计划，或记录自由训练。","Свободная тренировка":"自由训练","Добавить упражнение":"添加动作","Отдых":"休息","мин":"分钟","с":"秒","Вес,":"重量，","Повторы":"次数","Добавить подход":"添加一组","Убрать":"移除","Удалить подход":"删除组","Здесь появятся рекорды и графики после первой записанной тренировки.":"首次记录训练后，这里将显示纪录和图表。","Рекорд веса":"重量纪录","Рекорд повторов":"次数纪录","Расчётный максимум на 1 раз":"估算单次最大重量","Объём за всё время":"累计训练量","Тренировок с ним":"该动作训练次数","История":"历史记录","Тренеру":"询问教练","Удалить эту тренировку из журнала?":"从日志中删除这次训练吗？","Думаю…":"思考中…","Вес тела:":"体重：","Дата":"日期","Сегодня тренировок ещё нет.":"今天还没有训练。","В этот день тренировок нет.":"这一天没有训练。","Профиль":"个人资料","Настройки":"设置","Прогресс":"进度","Запись":"训练记录","Планы":"计划","Тренер":"教练","Личный кабинет":"个人资料","Замеры":"身体测量","Редактировать тренировку":"编辑训练","Новая тренировка":"新训练","Сохранить тренировку":"保存训练","Редактировать":"编辑","Начать":"开始","Удалить":"删除","Отмена":"取消","Добавить":"添加","Скрыть":"隐藏","Загрузить":"导入","Копировать":"复制","Резервная копия":"备份","Не выбрано":"未选择","Все":"全部","Отключён":"关闭","сек.":"秒"},"ja":{"Журнал тренировок":"トレーニング記録","Мой календарь":"カレンダー","Мои тренировки":"トレーニング","Составить тренировку":"トレーニングを作成","Пока пусто. Составьте первую тренировку: название и список упражнений.":"まだ記録がありません。名前と種目を入力して最初のトレーニングを作成してください。","Выберите тренировку. Подходы подставятся из прошлого раза.":"トレーニングを選択してください。セットは前回の内容から入力されます。","Сначала составьте тренировку, либо запишите свободную.":"先にトレーニングを作成するか、フリートレーニングを記録してください。","Свободная тренировка":"フリートレーニング","Добавить упражнение":"種目を追加","Отдых":"休憩","мин":"分","с":"秒","Вес,":"重量","Повторы":"回数","Добавить подход":"セットを追加","Убрать":"削除","Удалить подход":"セットを削除","Здесь появятся рекорды и графики после первой записанной тренировки.":"最初のトレーニングを記録すると、記録とグラフが表示されます。","Рекорд веса":"重量記録","Рекорд повторов":"回数記録","Расчётный максимум на 1 раз":"推定1回最大重量","Объём за всё время":"累計ボリューム","Тренировок с ним":"この種目の回数","История":"履歴","Тренеру":"コーチへ","Удалить эту тренировку из журнала?":"このトレーニングを記録から削除しますか？","Думаю…":"考え中…","Вес тела:":"体重：","Дата":"日付","Сегодня тренировок ещё нет.":"今日はまだトレーニングがありません。","В этот день тренировок нет.":"この日のトレーニングはありません。","Профиль":"プロフィール","Настройки":"設定","Прогресс":"進捗","Запись":"記録","Планы":"計画","Тренер":"コーチ","Личный кабинет":"プロフィール","Замеры":"測定値","Редактировать тренировку":"トレーニングを編集","Новая тренировка":"新しいトレーニング","Сохранить тренировку":"トレーニングを保存","Редактировать":"編集","Начать":"開始","Удалить":"削除","Отмена":"キャンセル","Добавить":"追加","Скрыть":"非表示","Загрузить":"読み込む","Копировать":"コピー","Резервная копия":"バックアップ","Не выбрано":"未選択","Все":"すべて","Отключён":"オフ","сек.":"秒"},"hi":{"Журнал тренировок":"वर्कआउट डायरी","Мой календарь":"मेरा कैलेंडर","Мои тренировки":"मेरे वर्कआउट","Составить тренировку":"वर्कआउट बनाएँ","Пока пусто. Составьте первую тренировку: название и список упражнений.":"अभी खाली है। नाम और व्यायाम जोड़कर पहला वर्कआउट बनाएँ।","Выберите тренировку. Подходы подставятся из прошлого раза.":"वर्कआउट चुनें। सेट पिछली बार से भर जाएँगे।","Сначала составьте тренировку, либо запишите свободную.":"पहले वर्कआउट बनाएँ या फ्री वर्कआउट दर्ज करें।","Свободная тренировка":"फ्री वर्कआउट","Добавить упражнение":"व्यायाम जोड़ें","Отдых":"आराम","мин":"मिनट","с":"सेकंड","Вес,":"वजन,","Повторы":"दोहराव","Добавить подход":"सेट जोड़ें","Убрать":"हटाएँ","Удалить подход":"सेट हटाएँ","Здесь появятся рекорды и графики после первой записанной тренировки.":"पहला वर्कआउट दर्ज करने के बाद रिकॉर्ड और चार्ट यहाँ दिखेंगे।","Рекорд веса":"वजन रिकॉर्ड","Рекорд повторов":"दोहराव रिकॉर्ड","Расчётный максимум на 1 раз":"अनुमानित एक-रेप अधिकतम","Объём за всё время":"कुल वॉल्यूम","Тренировок с ним":"इस व्यायाम के सत्र","История":"इतिहास","Тренеру":"ट्रेनर से पूछें","Удалить эту тренировку из журнала?":"क्या इस वर्कआउट को डायरी से हटाएँ?","Думаю…":"सोच रहा हूँ…","Вес тела:":"शरीर का वजन:","Дата":"तारीख","Сегодня тренировок ещё нет.":"आज अभी कोई वर्कआउट नहीं।","В этот день тренировок нет.":"इस दिन कोई वर्कआउट नहीं।","Профиль":"प्रोफ़ाइल","Настройки":"सेटिंग्स","Прогресс":"प्रगति","Запись":"वर्कआउट दर्ज करें","Планы":"योजनाएँ","Тренер":"ट्रेनर","Личный кабинет":"प्रोफ़ाइल","Замеры":"माप","Редактировать тренировку":"वर्कआउट संपादित करें","Новая тренировка":"नया वर्कआउट","Сохранить тренировку":"वर्कआउट सहेजें","Редактировать":"संपादित करें","Начать":"शुरू करें","Удалить":"हटाएँ","Отмена":"रद्द करें","Добавить":"जोड़ें","Скрыть":"छिपाएँ","Загрузить":"लोड करें","Копировать":"कॉपी करें","Резервная копия":"बैकअप","Не выбрано":"चयन नहीं किया","Все":"सभी","Отключён":"बंद","сек.":"सेकंड"}};
Object.assign(COMPLETE_WORDS.de,{'Журнал':'Trainings','тренировок':'tagebuch'});
Object.assign(COMPLETE_WORDS.es,{'Журнал':'Diario','тренировок':'de entrenamiento'});
Object.assign(COMPLETE_WORDS.fr,{'Журнал':'Journal','тренировок':'d’entraînement'});
Object.assign(COMPLETE_WORDS.zh,{'Журнал':'训练','тренировок':'日志'});
Object.assign(COMPLETE_WORDS.ja,{'Журнал':'トレーニング','тренировок':'記録'});
Object.assign(COMPLETE_WORDS.hi,{'Журнал':'वर्कआउट','тренировок':'डायरी'});
Object.keys(COMPLETE_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),COMPLETE_WORDS[k]));
const HINT_WORDS={"en":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"Nothing here yet. Create your first workout by adding a name and exercises.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Choose a workout. Sets will be prefilled from your previous session.","Сначала составьте тренировку, либо запишите свободную.":"Create a workout first, or log a free workout.","Здесь появятся рекорды и графики после первой записанной тренировки.":"Records and charts will appear after your first logged workout.","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"The coach can see your profile, body weight, plans, and recent workouts when you send a message. This is not medical advice.","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"The AI coach requires the OPENAI_API_KEY and OPENAI_MODEL server settings.","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"A notification is sent when the rest timer ends, while the browser is open. Your browser must support notifications.","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Data is stored only in this browser. The AI coach receives it only when you send a message.","Вес тела записывается во вкладке «Прогресс».":"Record your body weight in the Progress tab.","Сегодня тренировок ещё нет.":"No workouts yet today.","В этот день тренировок нет.":"No workouts on this day.","Добавьте упражнения в том порядке, в каком будете их делать.":"Add exercises in the order you plan to do them.","Введите название и добавьте хотя бы одно упражнение.":"Enter a name and add at least one exercise.","Название, например «Грудь и трицепс»":"Name, e.g. “Chest and triceps”","Например, жим лёжа":"For example, bench press","Ничего не нашлось. Введите своё название в поле выше.":"No matches found. Enter a custom name in the field above.","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"Copy the data and save it in your notes. To move it to another device, paste the text there and select “Import”.","Записывайте вес раз в несколько дней, и здесь появится график.":"Log your body weight every few days and a chart will appear here.","График появится после двух тренировок с этим упражнением.":"A chart will appear after you log this exercise twice.","Время отдыха закончилось. Следующий подход!":"Rest time is over. Next set!","Укажите повторы хотя бы в одном подходе.":"Enter the reps for at least one set.","Данные обрабатываются этим сервисом по его правилам.":"Your data is processed by this service according to its policies.","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"Choose a quick prompt or write a question below. A ready-to-use prompt with your data will appear here."},"de":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"Noch ist nichts vorhanden. Erstelle dein erstes Training mit einem Namen und Übungen.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Wähle ein Training. Die Sätze werden aus der letzten Einheit übernommen.","Сначала составьте тренировку, либо запишите свободную.":"Erstelle zuerst ein Training oder erfasse ein freies Training.","Здесь появятся рекорды и графики после первой записанной тренировки.":"Rekorde und Diagramme erscheinen nach deinem ersten erfassten Training.","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"Der Coach sieht dein Profil, Körpergewicht, deine Pläne und letzten Trainingseinheiten, wenn du eine Nachricht sendest. Dies ist keine medizinische Beratung.","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"Für den KI-Coach müssen OPENAI_API_KEY und OPENAI_MODEL auf dem Server eingerichtet sein.","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"Eine Benachrichtigung erscheint nach Ablauf des Pausentimers, solange der Browser geöffnet ist. Der Browser muss Benachrichtigungen unterstützen.","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Die Daten werden nur in diesem Browser gespeichert. Der KI-Coach erhält sie nur, wenn du ihm eine Nachricht sendest.","Вес тела записывается во вкладке «Прогресс».":"Dein Körpergewicht kannst du im Tab „Fortschritt“ erfassen.","Сегодня тренировок ещё нет.":"Heute gibt es noch keine Trainingseinheiten.","В этот день тренировок нет.":"An diesem Tag gibt es keine Trainingseinheiten.","Добавьте упражнения в том порядке, в каком будете их делать.":"Füge die Übungen in der Reihenfolge hinzu, in der du sie ausführen möchtest.","Введите название и добавьте хотя бы одно упражнение.":"Gib einen Namen ein und füge mindestens eine Übung hinzu.","Название, например «Грудь и трицепс»":"Name, z. B. „Brust und Trizeps“","Например, жим лёжа":"Zum Beispiel Bankdrücken","Ничего не нашлось. Введите своё название в поле выше.":"Keine Treffer. Gib oben einen eigenen Namen ein.","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"Kopiere die Daten und speichere sie in deinen Notizen. Zum Übertragen auf ein anderes Gerät füge den Text dort ein und wähle „Laden“.","Записывайте вес раз в несколько дней, и здесь появится график.":"Trage dein Gewicht alle paar Tage ein, dann erscheint hier ein Diagramm.","График появится после двух тренировок с этим упражнением.":"Ein Diagramm erscheint, nachdem du diese Übung zweimal erfasst hast.","Время отдыха закончилось. Следующий подход!":"Die Pause ist vorbei. Nächster Satz!","Укажите повторы хотя бы в одном подходе.":"Gib Wiederholungen für mindestens einen Satz ein.","Данные обрабатываются этим сервисом по его правилам.":"Deine Daten werden von diesem Dienst gemäß seinen Richtlinien verarbeitet.","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"Wähle eine Schnellfrage oder gib unten eine Frage ein. Hier erscheint dann ein fertiger Text mit deinen Daten."},"es":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"Todavía no hay nada. Crea tu primer entrenamiento con un nombre y una lista de ejercicios.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Elige un entrenamiento. Las series se rellenarán con los datos de la última sesión.","Сначала составьте тренировку, либо запишите свободную.":"Primero crea un entrenamiento o registra uno libre.","Здесь появятся рекорды и графики после первой записанной тренировки.":"Aquí aparecerán récords y gráficos después de registrar tu primer entrenamiento.","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"El entrenador puede ver tu perfil, peso corporal, planes y entrenamientos recientes cuando envías un mensaje. Esto no es una consulta médica.","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"El entrenador con IA requiere configurar OPENAI_API_KEY y OPENAI_MODEL en el servidor.","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"Se envía una notificación al terminar el temporizador de descanso mientras el navegador esté abierto. El navegador debe admitir notificaciones.","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Los datos se guardan solo en este navegador. El entrenador con IA solo los recibe cuando le envías un mensaje.","Вес тела записывается во вкладке «Прогресс».":"Registra tu peso corporal en la pestaña «Progreso».","Сегодня тренировок ещё нет.":"Todavía no hay entrenamientos hoy.","В этот день тренировок нет.":"No hay entrenamientos en este día.","Добавьте упражнения в том порядке, в каком будете их делать.":"Añade los ejercicios en el orden en que los realizarás.","Введите название и добавьте хотя бы одно упражнение.":"Introduce un nombre y añade al menos un ejercicio.","Название, например «Грудь и трицепс»":"Nombre, por ejemplo, «Pecho y tríceps»","Например, жим лёжа":"Por ejemplo, press de banca","Ничего не нашлось. Введите своё название в поле выше.":"No se encontraron resultados. Escribe un nombre propio en el campo superior.","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"Copia los datos y guárdalos en tus notas. Para transferirlos a otro dispositivo, pega el texto allí y pulsa «Cargar».","Записывайте вес раз в несколько дней, и здесь появится график.":"Registra tu peso cada pocos días y aparecerá un gráfico aquí.","График появится после двух тренировок с этим упражнением.":"El gráfico aparecerá después de registrar este ejercicio dos veces.","Время отдыха закончилось. Следующий подход!":"¡Se acabó el descanso! Siguiente serie.","Укажите повторы хотя бы в одном подходе.":"Introduce las repeticiones de al menos una serie.","Данные обрабатываются этим сервисом по его правилам.":"Este servicio procesa tus datos según sus propias políticas.","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"Elige una pregunta rápida o escribe una pregunta abajo. Aquí aparecerá un texto listo con tus datos."},"fr":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"Rien pour le moment. Créez votre première séance avec un nom et une liste d’exercices.","Выберите тренировку. Подходы подставятся из прошлого раза.":"Choisissez une séance. Les séries seront reprises de votre dernière séance.","Сначала составьте тренировку, либо запишите свободную.":"Créez d’abord une séance ou enregistrez une séance libre.","Здесь появятся рекорды и графики после первой записанной тренировки.":"Les records et graphiques apparaîtront après votre première séance enregistrée.","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"Le coach peut consulter votre profil, votre poids, vos programmes et vos dernières séances lorsque vous envoyez un message. Ceci ne constitue pas un avis médical.","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"Le coach IA nécessite les paramètres serveur OPENAI_API_KEY et OPENAI_MODEL.","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"Une notification est envoyée à la fin du minuteur de repos tant que le navigateur reste ouvert. Le navigateur doit prendre en charge les notifications.","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"Les données sont stockées uniquement dans ce navigateur. Le coach IA ne les reçoit que lorsque vous lui envoyez un message.","Вес тела записывается во вкладке «Прогресс».":"Enregistrez votre poids dans l’onglet « Progression ».","Сегодня тренировок ещё нет.":"Aucune séance aujourd’hui pour le moment.","В этот день тренировок нет.":"Aucune séance ce jour-là.","Добавьте упражнения в том порядке, в каком будете их делать.":"Ajoutez les exercices dans l’ordre où vous comptez les effectuer.","Введите название и добавьте хотя бы одно упражнение.":"Saisissez un nom et ajoutez au moins un exercice.","Название, например «Грудь и трицепс»":"Nom, par exemple « Pectoraux et triceps »","Например, жим лёжа":"Par exemple, développé couché","Ничего не нашлось. Введите своё название в поле выше.":"Aucun résultat. Saisissez un nom personnalisé dans le champ ci-dessus.","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"Copiez les données et conservez-les dans vos notes. Pour les transférer sur un autre appareil, collez le texte puis choisissez « Charger ».","Записывайте вес раз в несколько дней, и здесь появится график.":"Notez votre poids tous les quelques jours pour faire apparaître un graphique ici.","График появится после двух тренировок с этим упражнением.":"Un graphique apparaîtra après deux séances avec cet exercice.","Время отдыха закончилось. Следующий подход!":"La pause est terminée. Série suivante !","Укажите повторы хотя бы в одном подходе.":"Saisissez les répétitions d’au moins une série.","Данные обрабатываются этим сервисом по его правилам.":"Vos données sont traitées par ce service conformément à ses règles.","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"Choisissez une question rapide ou écrivez votre question ci-dessous. Un texte prêt à l’emploi avec vos données apparaîtra ici."},"zh":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"目前为空。请创建第一个训练计划，填写名称并添加动作。","Выберите тренировку. Подходы подставятся из прошлого раза.":"选择一个训练计划。组数和数据将沿用上次训练记录。","Сначала составьте тренировку, либо запишите свободную.":"请先创建训练计划，或记录一次自由训练。","Здесь появятся рекорды и графики после первой записанной тренировки.":"记录第一次训练后，这里会显示个人纪录和图表。","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"发送消息时，教练可以查看你的个人资料、体重、计划和近期训练记录。这不是医疗建议。","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"AI 教练需要在服务器中配置 OPENAI_API_KEY 和 OPENAI_MODEL。","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"浏览器保持打开时，休息计时结束会发送通知。浏览器必须支持通知功能。","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"数据仅保存在此浏览器中。只有发送消息时，AI 教练才会收到这些数据。","Вес тела записывается во вкладке «Прогресс».":"请在“进度”页面记录体重。","Сегодня тренировок ещё нет.":"今天还没有训练记录。","В этот день тренировок нет.":"这一天没有训练记录。","Добавьте упражнения в том порядке, в каком будете их делать.":"请按实际训练顺序添加动作。","Введите название и добавьте хотя бы одно упражнение.":"请输入名称并至少添加一个动作。","Название, например «Грудь и трицепс»":"名称，例如“胸部和肱三头肌”","Например, жим лёжа":"例如：杠铃卧推","Ничего не нашлось. Введите своё название в поле выше.":"没有找到结果。请在上方输入自定义名称。","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"复制数据并保存到备忘录。要转移到其他设备，请粘贴文本并点击“导入”。","Записывайте вес раз в несколько дней, и здесь появится график.":"每隔几天记录一次体重，图表就会显示在这里。","График появится после двух тренировок с этим упражнением.":"记录两次该动作的训练后，就会显示图表。","Время отдыха закончилось. Следующий подход!":"休息结束！开始下一组！","Укажите повторы хотя бы в одном подходе.":"请至少为一组填写次数。","Данные обрабатываются этим сервисом по его правилам.":"此服务将按照其政策处理你的数据。","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"选择快捷问题或在下方输入问题，这里会生成包含你数据的提示文本。"},"ja":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"まだ記録がありません。名前と種目を入力して、最初のトレーニングを作成してください。","Выберите тренировку. Подходы подставятся из прошлого раза.":"トレーニングを選択してください。セットは前回の内容から入力されます。","Сначала составьте тренировку, либо запишите свободную.":"先にトレーニングを作成するか、フリートレーニングを記録してください。","Здесь появятся рекорды и графики после первой записанной тренировки.":"最初のトレーニングを記録すると、記録とグラフがここに表示されます。","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация。":"メッセージを送信すると、コーチはプロフィール、体重、プラン、最近のトレーニングを確認できます。医療相談ではありません。","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"AIコーチの利用には、サーバーでOPENAI_API_KEYとOPENAI_MODELの設定が必要です。","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"ブラウザーを開いている間、休憩タイマー終了時に通知が届きます。ブラウザーが通知に対応している必要があります。","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"データはこのブラウザー内にのみ保存されます。AIコーチにデータが送られるのは、メッセージを送信したときだけです。","Вес тела записывается во вкладке «Прогресс».":"体重は「進捗」タブで記録してください。","Сегодня тренировок ещё нет.":"今日はまだトレーニングがありません。","В этот день тренировок нет.":"この日のトレーニング記録はありません。","Добавьте упражнения в том порядке, в каком будете их делать.":"実際に行う順番で種目を追加してください。","Введите название и добавьте хотя бы одно упражнение.":"名前を入力し、少なくとも1種目を追加してください。","Название, например «Грудь и трицепс»":"名前の例：「胸と上腕三頭筋」","Например, жим лёжа":"例：ベンチプレス","Ничего не нашлось. Введите своё название в поле выше.":"見つかりませんでした。上の欄に任意の名前を入力してください。","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"データをコピーしてメモに保存してください。別の端末に移すには、テキストを貼り付けて「読み込む」を選択します。","Записывайте вес раз в несколько дней, и здесь появится график。":"数日ごとに体重を記録すると、ここにグラフが表示されます。","График появится после двух тренировок с этим упражнением.":"この種目を2回記録するとグラフが表示されます。","Время отдыха закончилось. Следующий подход!":"休憩終了！次のセットです。","Укажите повторы хотя бы в одном подходе.":"少なくとも1セットの回数を入力してください。","Данные обрабатываются этим сервисом по его правилам.":"データはこのサービスのポリシーに従って処理されます。","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"クイック質問を選ぶか、下に質問を入力してください。データを含むプロンプトがここに表示されます。"},"hi":{"Пока пусто. Составьте первую тренировку: название и список упражнений.":"अभी कुछ नहीं है। नाम और व्यायामों की सूची देकर अपना पहला वर्कआउट बनाएँ।","Выберите тренировку. Подходы подставятся из прошлого раза.":"वर्कआउट चुनें। सेट पिछली बार के रिकॉर्ड से भर दिए जाएँगे।","Сначала составьте тренировку, либо запишите свободную.":"पहले वर्कआउट बनाएँ या एक स्वतंत्र वर्कआउट दर्ज करें।","Здесь появятся рекорды и графики после первой записанной тренировки.":"पहला वर्कआउट दर्ज करने के बाद यहाँ रिकॉर्ड और चार्ट दिखाई देंगे।","Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.":"संदेश भेजने पर ट्रेनर आपकी प्रोफ़ाइल, शरीर का वजन, योजनाएँ और हाल के वर्कआउट देख सकता है। यह चिकित्सा सलाह नहीं है।","Для работы ИИ-тренера нужны серверные настройки OPENAI_API_KEY и OPENAI_MODEL.":"AI ट्रेनर के लिए सर्वर पर OPENAI_API_KEY और OPENAI_MODEL सेट करना आवश्यक है।","Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.":"ब्राउज़र खुला रहने पर आराम का टाइमर समाप्त होने पर सूचना भेजी जाती है। ब्राउज़र में सूचनाओं का समर्थन होना चाहिए।","Данные хранятся только в этом браузере. ИИ-тренер получает их, только когда вы отправляете ему сообщение.":"डेटा केवल इसी ब्राउज़र में संग्रहीत होता है। AI ट्रेनर को यह डेटा तभी मिलता है जब आप संदेश भेजते हैं।","Вес тела записывается во вкладке «Прогресс».":"शरीर का वजन «प्रगति» टैब में दर्ज करें।","Сегодня тренировок ещё нет.":"आज अभी तक कोई वर्कआउट नहीं है।","В этот день тренировок нет.":"इस दिन कोई वर्कआउट नहीं है।","Добавьте упражнения в том порядке, в каком будете их делать.":"व्यायाम उसी क्रम में जोड़ें जिसमें आप उन्हें करेंगे।","Введите название и добавьте хотя бы одно упражнение.":"नाम दर्ज करें और कम से कम एक व्यायाम जोड़ें।","Название, например «Грудь и трицепс»":"नाम, उदाहरण: «छाती और ट्राइसेप्स»","Например, жим лёжа":"उदाहरण के लिए, बेंच प्रेस","Ничего не нашлось. Введите своё название в поле выше.":"कुछ नहीं मिला। ऊपर दिए गए फ़ील्ड में अपना नाम दर्ज करें।","Скопируйте данные и сохраните в заметках. Чтобы перенести их на другое устройство, вставьте текст там и нажмите «Загрузить».":"डेटा कॉपी करके नोट्स में सहेजें। दूसरे डिवाइस पर ले जाने के लिए टेक्स्ट पेस्ट करें और «लोड करें» चुनें।","Записывайте вес раз в несколько дней, и здесь появится график.":"हर कुछ दिनों में अपना वजन दर्ज करें; यहाँ चार्ट दिखाई देगा।","График появится после двух тренировок с этим упражнением.":"इस व्यायाम के दो वर्कआउट दर्ज करने के बाद चार्ट दिखाई देगा।","Время отдыха закончилось. Следующий подход!":"आराम का समय समाप्त हुआ। अगला सेट!","Укажите повторы хотя бы в одном подходе.":"कम से कम एक सेट के लिए रेप्स दर्ज करें।","Данные обрабатываются этим сервисом по его правилам.":"यह सेवा अपनी नीतियों के अनुसार आपके डेटा को संसाधित करती है।","Нажмите быстрый запрос или напишите вопрос ниже, и здесь появится готовый текст с вашими данными.":"त्वरित प्रश्न चुनें या नीचे अपना प्रश्न लिखें। आपके डेटा के साथ तैयार प्रॉम्प्ट यहाँ दिखाई देगा।"}};
Object.keys(HINT_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),HINT_WORDS[k]));
const SECTION_WORDS={"en":{"Показать данные":"Show data","Записать":"Save","Вес тела, кг":"Body weight, kg","Вес тела, lb":"Body weight, lb","вес тела":"body weight","расчётный максимум":"estimated max","Лучший подход, повторы":"Best set, reps","Рекорд веса":"Weight record","Рекорд повторов":"Rep record","Расчётный максимум на 1 раз":"Estimated one-rep max","Объём за всё время":"Total volume","Тренировок с ним":"Sessions with this exercise","Последняя запись: ":"Last entry: ","История":"History","Тренеру":"Ask coach","Скопировано":"Copied","Выделите текст и скопируйте вручную":"Select the text and copy it manually","ИИ-тренер":"AI coach","Сообщение тренеру":"Message the coach","Нейросеть":"AI provider","Думаю…":"Thinking…"},"de":{"Показать данные":"Daten anzeigen","Записать":"Speichern","Вес тела, кг":"Körpergewicht, kg","Вес тела, lb":"Körpergewicht, lb","вес тела":"Körpergewicht","расчётный максимум":"geschätztes Maximum","Лучший подход, повторы":"Bester Satz, Wiederholungen","Рекорд веса":"Gewichtsrekord","Рекорд повторов":"Wiederholungsrekord","Расчётный максимум на 1 раз":"Geschätztes 1-Wiederholungs-Maximum","Объём за всё время":"Gesamtvolumen","Тренировок с ним":"Einheiten mit dieser Übung","История":"Verlauf","Тренеру":"Zum Coach","Скопировано":"Kopiert","ИИ-тренер":"KI-Coach","Сообщение тренеру":"Nachricht an den Coach","Нейросеть":"KI-Anbieter","Думаю…":"Denke nach…"},"es":{"Показать данные":"Mostrar datos","Записать":"Guardar","Вес тела, кг":"Peso corporal, kg","Вес тела, lb":"Peso corporal, lb","вес тела":"peso corporal","расчётный максимум":"máximo estimado","Лучший подход, повторы":"Mejor serie, repeticiones","Рекорд веса":"Récord de peso","Рекорд повторов":"Récord de repeticiones","Расчётный максимум на 1 раз":"Máximo estimado de una repetición","Объём за всё время":"Volumen total","Тренировок с ним":"Sesiones con este ejercicio","История":"Historial","Тренеру":"Al entrenador","Скопировано":"Copiado","ИИ-тренер":"Entrenador IA","Сообщение тренеру":"Mensaje para el entrenador","Нейросеть":"Proveedor de IA","Думаю…":"Pensando…"},"fr":{"Показать данные":"Afficher les données","Записать":"Enregistrer","Вес тела, кг":"Poids corporel, kg","Вес тела, lb":"Poids corporel, lb","вес тела":"poids corporel","расчётный максимум":"maximum estimé","Лучший подход, повторы":"Meilleure série, répétitions","Рекорд веса":"Record de poids","Рекорд повторов":"Record de répétitions","Расчётный максимум на 1 раз":"Maximum estimé sur une répétition","Объём за всё время":"Volume total","Тренировок с ним":"Séances avec cet exercice","История":"Historique","Тренеру":"Au coach","Скопировано":"Copié","ИИ-тренер":"Coach IA","Сообщение тренеру":"Message au coach","Нейросеть":"Fournisseur IA","Думаю…":"Réflexion…"},"zh":{"Показать данные":"显示数据","Записать":"保存","Вес тела, кг":"体重，kg","Вес тела, lb":"体重，lb","вес тела":"体重","расчётный максимум":"估算最大重量","Лучший подход, повторы":"最佳组，次数","Рекорд веса":"重量纪录","Рекорд повторов":"次数纪录","Расчётный максимум на 1 раз":"单次最大重量估算","Объём за всё время":"总训练量","Тренировок с ним":"该动作训练次数","История":"历史记录","Тренеру":"询问教练","Скопировано":"已复制","ИИ-тренер":"AI 教练","Сообщение тренеру":"发送给教练的消息","Нейросеть":"AI 服务","Думаю…":"思考中…"},"ja":{"Показать данные":"データを表示","Записать":"記録する","Вес тела, кг":"体重 kg","Вес тела, lb":"体重 lb","вес тела":"体重","расчётный максимум":"推定最大重量","Лучший подход, повторы":"ベストセット、回数","Рекорд веса":"重量記録","Рекорд повторов":"回数記録","Расчётный максимум на 1 раз":"推定1回最大重量","Объём за всё время":"累計ボリューム","Тренировок с ним":"この種目のトレーニング回数","История":"履歴","Тренеру":"コーチへ","Скопировано":"コピーしました","ИИ-тренер":"AIコーチ","Сообщение тренеру":"コーチへのメッセージ","Нейросеть":"AIサービス","Думаю…":"考え中…"},"hi":{"Показать данные":"डेटा दिखाएँ","Записать":"दर्ज करें","Вес тела, кг":"शरीर का वजन, kg","Вес тела, lb":"शरीर का वजन, lb","вес тела":"शरीर का वजन","расчётный максимум":"अनुमानित अधिकतम","Лучший подход, повторы":"सर्वश्रेष्ठ सेट, रेप्स","Рекорд веса":"वजन रिकॉर्ड","Рекорд повторов":"रेप्स रिकॉर्ड","Расчётный максимум на 1 раз":"एक रेप का अनुमानित अधिकतम","Объём за всё время":"कुल वॉल्यूम","Тренировок с ним":"इस व्यायाम के सत्र","История":"इतिहास","Тренеру":"ट्रेनर से पूछें","Скопировано":"कॉपी किया गया","ИИ-тренер":"AI ट्रेनर","Сообщение тренеру":"ट्रेनर को संदेश","Нейросеть":"AI सेवा","Думаю…":"सोच रहा हूँ…"}};
Object.keys(SECTION_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),SECTION_WORDS[k]));
const UI_WORDS={
 en:{'ИИ-тренер (API)':'AI coach (API)','ChatGPT (вручную)':'ChatGPT (manual)','Gemini (вручную)':'Gemini (manual)','Отдых закончен':'Rest finished'},
 de:{'ИИ-тренер (API)':'KI-Trainer (API)','ChatGPT (вручную)':'ChatGPT (manuell)','Gemini (вручную)':'Gemini (manuell)','Отдых закончен':'Pause beendet'},
 es:{'ИИ-тренер (API)':'Entrenador IA (API)','ChatGPT (вручную)':'ChatGPT (manual)','Gemini (вручную)':'Gemini (manual)','Отдых закончен':'Descanso terminado'},
 fr:{'ИИ-тренер (API)':'Coach IA (API)','ChatGPT (вручную)':'ChatGPT (manuel)','Gemini (вручную)':'Gemini (manuel)','Отдых закончен':'Repos terminé'},
 zh:{'ИИ-тренер (API)':'AI 教练（API）','ChatGPT (вручную)':'ChatGPT（手动）','Gemini (вручную)':'Gemini（手动）','Отдых закончен':'休息结束'},
 ja:{'ИИ-тренер (API)':'AIコーチ（API）','ChatGPT (вручную)':'ChatGPT（手動）','Gemini (вручную)':'Gemini（手動）','Отдых закончен':'休憩終了'},
 hi:{'ИИ-тренер (API)':'AI ट्रेनर (API)','ChatGPT (вручную)':'ChatGPT (मैनुअल)','Gemini (вручную)':'Gemini (मैनुअल)','Отдых закончен':'आराम समाप्त'}
};
Object.keys(UI_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),UI_WORDS[k]));
const SHELL_WORDS={
 en:{"Твой путь":"Your path","к сильной версии себя":"to a stronger you","Загрузка...":"Loading...","Установить":"Install","Личный кабинет":"Profile","Таймер отдыха":"Rest timer","Отдых":"Rest","Стоп":"Stop"},
 de:{"Твой путь":"Dein Weg","к сильной версии себя":"zu einem stärkeren Ich","Загрузка...":"Wird geladen...","Установить":"Installieren","Личный кабинет":"Profil","Таймер отдыха":"Pausentimer","Отдых":"Pause","Стоп":"Stopp"},
 es:{"Твой путь":"Tu camino","к сильной версии себя":"hacia una versión más fuerte de ti","Загрузка...":"Cargando...","Установить":"Instalar","Личный кабинет":"Perfil","Таймер отдыха":"Temporizador de descanso","Отдых":"Descanso","Стоп":"Parar"},
 fr:{"Твой путь":"Votre chemin","к сильной версии себя":"vers une version plus forte de vous-même","Загрузка...":"Chargement...","Установить":"Installer","Личный кабинет":"Profil","Таймер отдыха":"Minuteur de repos","Отдых":"Repos","Стоп":"Arrêter"},
 zh:{"Твой путь":"你的道路","к сильной версии себя":"通往更强大的自己","Загрузка...":"正在加载...","Установить":"安装","Личный кабинет":"个人资料","Таймер отдыха":"休息计时器","Отдых":"休息","Стоп":"停止"},
 ja:{"Твой путь":"あなたの道","к сильной версии себя":"より強い自分へ","Загрузка...":"読み込み中...","Установить":"インストール","Личный кабинет":"プロフィール","Таймер отдыха":"休憩タイマー","Отдых":"休憩","Стоп":"停止"},
 hi:{"Твой путь":"आपका रास्ता","к сильной версии себя":"अपने मजबूत रूप की ओर","Загрузка...":"लोड हो रहा है...","Установить":"इंस्टॉल करें","Личный кабинет":"प्रोफ़ाइल","Таймер отдыха":"आराम टाइमर","Отдых":"आराम","Стоп":"रोकें"}
};
Object.keys(SHELL_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),SHELL_WORDS[k]));
Object.assign(WORDS.en,{
 'Удерживай название до подсветки, затем перетащи.':'Hold the name until highlighted, then drag.',
 'Отменить':'Undo','Отменить перенос':'Undo move','В план':'Create plan','Заменить черновик плана?':'Replace the draft plan?',
 'Сводка тренировки':'Workout summary','Выполнено подходов':'Completed sets','Пауза':'Pause','Продолжить':'Resume',
 'Начать с таймером':'Start with timer','Тренировка на паузе':'Workout paused',
 'Без таймера':'Without timer',
 'Сбросить время и отметки? В обычной записи сохраняются все заполненные подходы.':'Reset time and checkmarks? Manual mode saves all filled sets.',
 'Отмечай подходы галочкой. В историю попадут только отмеченные.':'Check off completed sets. Only checked sets go into your history.',
 'Не войдут в историю без отметки':'Unchecked sets excluded','Выполнено':'Completed','Готово':'Done',
 'Убрать 15 секунд':'Subtract 15 seconds','Добавить 15 секунд':'Add 15 seconds','Завершить отдых':'End rest',
 'Удалить упражнение и его данные?':'Remove this exercise and all its data?',
 'История':'History','Заметка':'Note','Заметка к упражнению':'Exercise note',
 'Техника, настройки тренажёра, ощущения':'Form, machine settings, how it felt',
 'Автоотдых для этого упражнения во всех тренировках':'Automatic rest for this exercise in all workouts',
 'По умолчанию':'Default','Выкл.':'Off','Свернуть':'Collapse','Развернуть':'Expand',
 'Заметки к упражнениям без сохранённых подходов не войдут в историю.':'Notes for exercises without saved sets will be excluded.',
 'Вес, подход':'Weight, set','Повторы, подход':'Reps, set','Проверь вес':'Check the weight',
 'Укажи целое число повторов':'Enter a whole number of reps','Переместить':'Move',
 'Отметь хотя бы один выполненный подход.':'Check off at least one set.','Время':'Time','Подходы':'Sets','Объём':'Volume',

 'Цель на неделю':'Weekly goal','Быстрая запись':'Quick log','Готовые программы':'Workout templates',
 'Все →':'All →','Продолжить тренировку':'Resume workout','Начать тренировку':'Start workout',
 'Повторить тренировку':'Repeat a workout','Изменить запись':'Edit workout','Изменить':'Edit','Повторить':'Repeat',
 'Черновик на устройстве':'Draft on this device','Заметка к тренировке':'Workout note','К записи':'Back to workout',
 'Самочувствие, техника, цели на следующий раз':'How you felt, technique, goals for next time',
 'Скачать копию':'Download backup','Восстановить':'Restore','Резервная копия':'Backup',
 'Файл JSON содержит планы, результаты, профиль, замеры и настройки.':'The JSON file includes plans, workouts, profile, measurements and settings.',
 'История тренировок':'Workout history','Больше подходов':'More sets','Сегодня':'Today',
 'Запланировать':'Schedule','Изменить план':'Change plan','Отменить план':'Cancel plan','Название тренировки':'Workout name'
});
const SESSION_WORDS={
 'Начать с таймером':['Mit Timer starten','计时开始','タイマー開始','Démarrer le chrono','टाइमर शुरू करें','Iniciar cronómetro'],
 'Сводка тренировки':['Trainingsübersicht','训练概览','トレーニング概要','Résumé de la séance','वर्कआउट सारांश','Resumen de la sesión'],
 'Пауза':['Pause','暂停','一時停止','Pause','रोकें','Pausar'],
 'Продолжить':['Fortsetzen','继续','再開','Reprendre','जारी रखें','Reanudar'],
 'Без таймера':['Ohne Timer','关闭计时','タイマーなし','Sans chrono','टाइमर के बिना','Sin cronómetro'],
 'Тренировка на паузе':['Training pausiert','训练已暂停','一時停止中','Séance en pause','वर्कआउट रुका है','Sesión en pausa'],
 'Сбросить время и отметки? В обычной записи сохраняются все заполненные подходы.':[
  'Zeit und Häkchen zurücksetzen? Ohne Timer werden alle ausgefüllten Sätze gespeichert.',
  '重置计时和勾选？普通模式会保存所有已填写的组。','時間とチェックをリセットしますか？通常モードでは入力した全セットを保存します。',
  'Réinitialiser la durée et les coches ? Sans chrono, toutes les séries renseignées seront enregistrées.',
  'समय और निशान हटाएँ? सामान्य मोड में सभी भरे हुए सेट सहेजे जाते हैं।','¿Borrar el tiempo y las marcas? Sin cronómetro se guardan todas las series rellenadas.'],
 'Отмечай подходы галочкой. В историю попадут только отмеченные.':[
  'Hake fertige Sätze ab. Nur markierte Sätze werden gespeichert.','请勾选完成的组。仅保存已勾选的组。','完了したセットにチェックを入れてください。チェックしたセットだけを記録します。',
  'Coche les séries terminées. Seules les séries cochées seront enregistrées.','पूरे किए गए सेट पर निशान लगाएँ। केवल चिह्नित सेट सहेजे जाएँगे।','Marca las series completadas. Solo se guardarán las marcadas.'],
 'Не войдут в историю без отметки':['Nicht markierte, ausgeschlossene Sätze','未勾选的组不会保存','未チェックのため記録されないセット','Séries non cochées exclues','बिना निशान के सेट सहेजे नहीं जाएँगे','Series sin marcar excluidas'],
 'Выполнено подходов':['Erledigte Sätze','已完成组数','完了したセット','Séries terminées','पूरे हुए सेट','Series completadas'],
 'Выполнено':['Erledigt','已完成','完了','Terminé','पूरा हुआ','Completada'],
 'Готово':['Fertig','完成','完了','Fait','पूरा','Hecho'],
 'Проверь вес':['Gewicht prüfen','请检查重量','重量を確認してください','Vérifie le poids','वज़न जाँचें','Comprueba el peso'],
 'Укажи целое число повторов':['Ganze Wiederholungszahl eingeben','次数应为正整数','回数は正の整数で入力してください','Indique un nombre entier de répétitions','दोहराव की पूरी संख्या दर्ज करें','Indica un número entero de repeticiones'],
 'Отметь хотя бы один выполненный подход.':['Markiere mindestens einen Satz.','请至少勾选一组。','1セット以上チェックしてください。','Coche au moins une série.','कम से कम एक सेट पर निशान लगाएँ।','Marca al menos una serie.'],
 'Переместить':['Verschieben','移动','移動','Déplacer','खिसकाएँ','Mover'],
 'Удерживай название до подсветки, затем перетащи.':['Namen bis zur Hervorhebung gedrückt halten, dann ziehen.','按住名称直到高亮，然后拖动。','名前を長押しし、強調表示されたらドラッグします。','Maintiens le nom appuyé jusqu’à ce qu’il soit surligné, puis fais glisser.','नाम को हाइलाइट होने तक दबाए रखें, फिर खींचें।','Mantén pulsado el nombre hasta que se resalte y arrastra.'],
 'Отменить':['Rückgängig','撤销','元に戻す','Annuler','वापस लें','Deshacer'],
 'Отменить перенос':['Verschieben rückgängig machen','撤销移动','移動を元に戻す','Annuler le déplacement','स्थान परिवर्तन वापस लें','Deshacer movimiento'],
 'В план':['Als Plan','创建计划','プランにする','Créer un plan','योजना बनाएँ','Crear plan'],
 'Заменить черновик плана?':['Planentwurf ersetzen?','替换计划草稿？','プランの下書きを置き換えますか？','Remplacer le brouillon du plan ?','योजना का ड्राफ़्ट बदलें?','¿Reemplazar el borrador del plan?'],
 'Время':['Zeit','时间','時間','Durée','समय','Tiempo'],
 'Подходы':['Sätze','组数','セット','Séries','सेट','Series'],
 'Объём':['Volumen','训练量','総負荷量','Volume','वॉल्यूम','Volumen'],
 'Вес, подход':['Gewicht, Satz','重量，组','重量、セット','Poids, série','वज़न, सेट','Peso, serie'],
 'Повторы, подход':['Wiederholungen, Satz','次数，组','回数、セット','Répétitions, série','दोहराव, सेट','Repeticiones, serie'],
 'Убрать 15 секунд':['15 Sekunden abziehen','减少15秒','15秒短縮','Retirer 15 secondes','15 सेकंड घटाएँ','Restar 15 segundos'],
 'Добавить 15 секунд':['15 Sekunden hinzufügen','增加15秒','15秒延長','Ajouter 15 secondes','15 सेकंड जोड़ें','Añadir 15 segundos'],
 'Завершить отдых':['Pause beenden','结束休息','休憩終了','Terminer le repos','आराम समाप्त करें','Finalizar descanso'],
 'Удалить упражнение и его данные?':['Übung und alle ihre Daten entfernen?','删除该动作及其所有数据？','種目とデータを削除しますか？','Supprimer cet exercice et ses données ?','व्यायाम और उसका डेटा हटाएँ?','¿Eliminar el ejercicio y sus datos?'],
 'История':['Verlauf','历史记录','履歴','Historique','इतिहास','Historial'],
 'Заметка':['Notiz','笔记','メモ','Note','नोट','Nota'],
 'Заметка к упражнению':['Übungsnotiz','动作笔记','種目メモ','Note sur cet exercice','व्यायाम का नोट','Nota del ejercicio'],
 'Техника, настройки тренажёра, ощущения':['Technik, Geräteeinstellungen, Gefühl','动作技巧、器械设置、感受','フォーム、マシン設定、感想','Technique, réglages, sensations','तकनीक, मशीन की सेटिंग, अनुभव','Técnica, ajustes de la máquina, sensaciones'],
 'Автоотдых для этого упражнения во всех тренировках':['Automatische Pause für diese Übung in allen Trainings','所有训练中此动作的自动休息时间','すべてのトレーニングでこの種目に適用する自動休憩','Repos automatique pour cet exercice dans toutes les séances','सभी वर्कआउट में इस व्यायाम के लिए स्वतः आराम','Descanso automático para este ejercicio en todas las sesiones'],
 'По умолчанию':['Standard','默认','デフォルト','Par défaut','डिफ़ॉल्ट','Predeterminado'],
 'Выкл.':['Aus','关闭','オフ','Non','बंद','No'],
 'Свернуть':['Einklappen','收起','折りたたむ','Réduire','समेटें','Contraer'],
 'Развернуть':['Ausklappen','展开','展開','Développer','विस्तार करें','Expandir'],
 'Заметки к упражнениям без сохранённых подходов не войдут в историю.':['Notizen zu Übungen ohne gespeicherte Sätze werden nicht gespeichert.','没有已保存组的动作笔记不会保存。','セットを保存しない種目のメモは履歴に残りません。','Les notes des exercices sans séries enregistrées seront exclues.','जिन व्यायामों का कोई सेट नहीं सहेजा गया, उनके नोट नहीं सहेजे जाएँगे।','Se omitirán las notas de ejercicios sin series guardadas.']
};
for(const [key,translations] of Object.entries(SESSION_WORDS)){
 ['de','zh','ja','fr','hi','es'].forEach((lang,i)=>{WORDS[lang][key]=translations[i]});
}
const androidUpdateLabels={
 'Приложение для Android':['Android app','Android-App','Android 应用','Android アプリ','Application Android','Android ऐप','Aplicación para Android'],
 'Проверить обновление':['Check for updates','Nach Updates suchen','检查更新','更新を確認','Rechercher une mise à jour','अपडेट देखें','Buscar actualizaciones'],
 'Скачать APK':['Download APK','APK herunterladen','下载 APK','APK をダウンロード','Télécharger l’APK','APK डाउनलोड करें','Descargar APK'],
 'Скачать и обновить':['Download and update','Herunterladen und aktualisieren','下载并更新','ダウンロードして更新','Télécharger et mettre à jour','डाउनलोड करें और अपडेट करें','Descargar y actualizar'],
 'Проверяем обновления…':['Checking for updates…','Suche nach Updates…','正在检查更新…','更新を確認中…','Recherche de mise à jour…','अपडेट देख रहे हैं…','Buscando actualizaciones…'],
 'Установлена актуальная версия.':['The app is up to date.','Die App ist auf dem neuesten Stand.','已安装最新版本。','最新バージョンです。','L’application est à jour.','ऐप अप टू डेट है।','La aplicación está actualizada.'],
 'Доступно обновление':['Update available','Update verfügbar','有可用更新','更新があります','Mise à jour disponible','अपडेट उपलब्ध है','Actualización disponible'],
 'Доступная версия':['Available version','Verfügbare Version','可用版本','利用可能なバージョン','Version disponible','उपलब्ध वर्शन','Versión disponible'],
 'Не удалось проверить обновление. Проверь подключение и попробуй ещё раз.':['Could not check for updates. Check your connection and try again.','Updates konnten nicht geprüft werden. Prüfe die Verbindung und versuche es erneut.','无法检查更新。请检查网络连接后重试。','更新を確認できませんでした。接続を確認して再試行してください。','Impossible de vérifier les mises à jour. Vérifiez votre connexion et réessayez.','अपडेट की जाँच नहीं हो सकी। कनेक्शन की जाँच करके फिर कोशिश करें।','No se pudo comprobar si hay actualizaciones. Revisa la conexión e inténtalo de nuevo.']
};
const cloudSyncLabels={
 'Последняя успешная синхронизация':['Last successful sync','Letzte erfolgreiche Synchronisierung','上次成功同步','前回の同期成功','Dernière synchronisation réussie','पिछली सफल सिंक','Última sincronización exitosa'],
 'Время последней синхронизации пока неизвестно.':['The last sync time is not available yet.','Der letzte Synchronisierungszeitpunkt ist noch unbekannt.','暂时无法获取上次同步时间。','前回の同期時刻はまだ不明です。','L’heure de la dernière synchronisation est encore inconnue.','पिछली सिंक का समय अभी उपलब्ध नहीं है।','Aún no se conoce la hora de la última sincronización.'],
 'Есть изменения, которые ещё не отправлены в облако.':['Some changes have not been sent to the cloud yet.','Einige Änderungen wurden noch nicht in die Cloud übertragen.','有些更改尚未上传到云端。','クラウドに送信されていない変更があります。','Certaines modifications n’ont pas encore été envoyées dans le cloud.','कुछ बदलाव अभी क्लाउड पर नहीं भेजे गए हैं।','Algunos cambios aún no se han enviado a la nube.']
};
const backupPreviewLabels={
 'Открыть копию':['Open backup','Sicherung öffnen','打开备份','バックアップを開く','Ouvrir la sauvegarde','बैकअप खोलें','Abrir copia'],
 'Просмотр резервной копии':['Backup preview','Sicherungsvorschau','备份预览','バックアップのプレビュー','Aperçu de la sauvegarde','बैकअप का पूर्वावलोकन','Vista previa de la copia'],
 'В журнале':['Current journal','Aktuelles Tagebuch','当前日志','現在の記録','Journal actuel','मौजूदा जर्नल','Diario actual'],
 'В копии':['In backup','In der Sicherung','备份中','バックアップ内','Dans la sauvegarde','बैकअप में','En la copia'],
 'Последняя тренировка':['Latest workout','Letztes Training','最近一次训练','直近のトレーニング','Dernier entraînement','पिछली ट्रेनिंग','Último entrenamiento'],
 'Скачать текущую копию':['Download current backup','Aktuelle Sicherung herunterladen','下载当前备份','現在のバックアップをダウンロード','Télécharger la sauvegarde actuelle','मौजूदा बैकअप डाउनलोड करें','Descargar copia actual'],
 'Восстановление заменит планы, историю, профиль, замеры и настройки и сбросит черновик тренировки.':['Restoring replaces plans, history, profile, measurements and settings, and clears the workout draft.','Die Wiederherstellung ersetzt Pläne, Verlauf, Profil, Messwerte und Einstellungen und löscht den Trainingsentwurf.','恢复会替换计划、历史、个人资料、测量记录和设置，并清除训练草稿。','復元するとプラン、履歴、プロフィール、測定値、設定が置き換わり、下書きが消去されます。','La restauration remplace les plans, l’historique, le profil, les mesures et les réglages, puis efface le brouillon.','बहाली से प्लान, इतिहास, प्रोफ़ाइल, माप और सेटिंग बदल जाएँगी और ट्रेनिंग का ड्राफ़्ट हट जाएगा।','La restauración reemplaza los planes, el historial, el perfil, las medidas y los ajustes, y borra el borrador.'],
 'Для этого аккаунта изменения также синхронизируются с облаком.':['Changes for this account also sync to the cloud.','Änderungen für dieses Konto werden auch mit der Cloud synchronisiert.','此账号的更改也会同步到云端。','このアカウントの変更はクラウドにも同期されます。','Les modifications de ce compte sont aussi synchronisées dans le cloud.','इस खाते के बदलाव क्लाउड से भी सिंक होते हैं।','Los cambios de esta cuenta también se sincronizan con la nube.'],
 'Журнал изменился. Открой копию снова для сравнения.':['The journal changed. Open the backup again to compare.','Das Tagebuch hat sich geändert. Öffne die Sicherung erneut.','日志已更改。请重新打开备份进行比较。','記録が変更されました。バックアップを開き直して比較してください。','Le journal a changé. Rouvre la sauvegarde pour comparer.','जर्नल बदल गया है। तुलना के लिए बैकअप फिर खोलें।','El diario cambió. Vuelve a abrir la copia para comparar.'],
 'Не удалось открыть файл. Выбери JSON-копию журнала.':['Could not open the file. Select a journal backup in JSON format.','Datei konnte nicht geöffnet werden. Wähle eine JSON-Sicherung.','无法打开文件。请选择 JSON 日志备份。','ファイルを開けませんでした。JSONバックアップを選択してください。','Impossible d’ouvrir le fichier. Choisis une sauvegarde JSON du journal.','फ़ाइल नहीं खुल सकी। जर्नल का JSON बैकअप चुनें।','No se pudo abrir el archivo. Elige una copia del diario en JSON.'],
 'Недостаточно места для восстановления.':['Not enough space to restore the backup.','Nicht genügend Speicherplatz für die Wiederherstellung.','空间不足，无法恢复备份。','復元に必要な空き容量がありません。','Espace insuffisant pour restaurer la sauvegarde.','बैकअप बहाल करने के लिए पर्याप्त जगह नहीं है।','No hay espacio suficiente para restaurar la copia.']
};
for(const [key,translations] of Object.entries({...toolLabels,...planningLabels,...androidUpdateLabels,...cloudSyncLabels,...backupPreviewLabels})){
 ['en','de','zh','ja','fr','hi','es'].forEach((lang,i)=>{WORDS[lang][key]=translations[i]});
}
const tr=t=>{
 const dict=WORDS[S.settings.language];
 return dict&&Object.hasOwn(dict,t)?dict[t]:t;
};
function translateTextNode(node,dict){
 if(node.parentElement?.classList.contains('exercise-memo'))return;
 const raw=node.nodeValue;
 const key=raw.trim();
 if(!key||!Object.hasOwn(dict,key))return;
 const translated=dict[key];
 // Writing unchanged text still triggers the translation observer.
 if(translated!==key)node.nodeValue=raw.replace(key,()=>translated);
}
const translateDomText=(root=document.body)=>{
 const dict=WORDS[S.settings.language]||{};
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 while(walker.nextNode())translateTextNode(walker.currentNode,dict);
 root.querySelectorAll?.('[placeholder],[title],[aria-label]').forEach(el=>['placeholder','title','aria-label'].forEach(attr=>{const value=el.getAttribute(attr);if(value&&Object.hasOwn(dict,value)&&dict[value]!==value)el.setAttribute(attr,dict[value])}));
};
let translationObserver=null;
const observeTranslations=()=>{
 if(translationObserver)translationObserver.disconnect();
 translateDomText(document.body);
 translationObserver=new MutationObserver(records=>{
  const dict=WORDS[S.settings.language]||{};
  records.forEach(record=>{
   if(record.type==='characterData')translateTextNode(record.target,dict);
   record.addedNodes.forEach(node=>{
    if(node.nodeType===Node.TEXT_NODE)translateTextNode(node,dict);
    else if(node.nodeType===Node.ELEMENT_NODE)translateDomText(node);
   });
  });
 });
 translationObserver.observe(document.body,{subtree:true,childList:true,characterData:true});
};


const ANATOMY_WORDS={
 en:{"АНАТОМИЧЕСКАЯ КАРТА":"ANATOMY MAP","подходов за выбранный период":"sets in selected period","Упражнения":"Exercises","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"No recorded load for this muscle in the selected period.","Грудь":"Chest","Спина":"Back","Плечи":"Shoulders","Бицепс":"Biceps","Трицепс":"Triceps","Квадрицепсы":"Quadriceps","Бицепс бедра":"Hamstrings","Ягодицы":"Glutes","Икры":"Calves","Пресс":"Abs","Предплечья":"Forearms","Трапеции":"Traps","Sternocostal head of pectoralis major muscle":"Sternocostal head of pectoralis major","Rectus femoris muscle":"Rectus femoris","Выбрать другое упражнение":"Choose another exercise","Открыть статистику упражнения":"Open exercise stats"},
 de:{"АНАТОМИЧЕСКАЯ КАРТА":"ANATOMIEKARTE","подходов за выбранный период":"Sätze im ausgewählten Zeitraum","Упражнения":"Übungen","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"Für diesen Muskel wurde im ausgewählten Zeitraum keine Belastung erfasst.","Грудь":"Brust","Спина":"Rücken","Плечи":"Schultern","Бицепс":"Bizeps","Трицепс":"Trizeps","Квадрицепсы":"Quadrizeps","Бицепс бедра":"Beinbeuger","Ягодицы":"Gesäß","Икры":"Waden","Пресс":"Bauch","Предплечья":"Unterarme","Трапеции":"Trapezmuskel","Sternocostal head of pectoralis major muscle":"Sternokostaler Kopf des großen Brustmuskels","Rectus femoris muscle":"Gerader Oberschenkelmuskel","Выбрать другое упражнение":"Andere Übung wählen","Открыть статистику упражнения":"Übungsstatistik öffnen"},
 es:{"АНАТОМИЧЕСКАЯ КАРТА":"MAPA ANATÓMICO","подходов за выбранный период":"series en el período seleccionado","Упражнения":"Ejercicios","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"No se ha registrado carga para este músculo en el período seleccionado.","Грудь":"Pecho","Спина":"Espalda","Плечи":"Hombros","Бицепс":"Bíceps","Трицепс":"Tríceps","Квадрицепсы":"Cuádriceps","Бицепс бедра":"Isquiotibiales","Ягодицы":"Glúteos","Икры":"Pantorrillas","Пресс":"Abdominales","Предплечья":"Antebrazos","Трапеции":"Trapecios","Sternocostal head of pectoralis major muscle":"Cabeza esternocostal del pectoral mayor","Rectus femoris muscle":"Recto femoral","Выбрать другое упражнение":"Elegir otro ejercicio","Открыть статистику упражнения":"Abrir estadísticas"},
 fr:{"АНАТОМИЧЕСКАЯ КАРТА":"CARTE ANATOMIQUE","подходов за выбранный период":"séries sur la période choisie","Упражнения":"Exercices","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"Aucune charge enregistrée pour ce muscle sur la période choisie.","Грудь":"Pectoraux","Спина":"Dos","Плечи":"Épaules","Бицепс":"Biceps","Трицепс":"Triceps","Квадрицепсы":"Quadriceps","Бицепс бедра":"Ischio-jambiers","Ягодицы":"Fessiers","Икры":"Mollets","Пресс":"Abdominaux","Предплечья":"Avant-bras","Трапеции":"Trapèzes","Sternocostal head of pectoralis major muscle":"Chef sternocostal du grand pectoral","Rectus femoris muscle":"Droit fémoral","Выбрать другое упражнение":"Choisir un autre exercice","Открыть статистику упражнения":"Voir les statistiques"},
 zh:{"АНАТОМИЧЕСКАЯ КАРТА":"肌肉解剖图","подходов за выбранный период":"所选期间的组数","Упражнения":"训练动作","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"所选期间没有记录该肌肉的训练负荷。","Грудь":"胸部","Спина":"背部","Плечи":"肩部","Бицепс":"肱二头肌","Трицепс":"肱三头肌","Квадрицепсы":"股四头肌","Бицепс бедра":"腘绳肌","Ягодицы":"臀肌","Икры":"小腿","Пресс":"腹肌","Предплечья":"前臂","Трапеции":"斜方肌","Sternocostal head of pectoralis major muscle":"胸大肌胸肋部","Rectus femoris muscle":"股直肌","Выбрать другое упражнение":"选择其他动作","Открыть статистику упражнения":"查看动作统计"},
 ja:{"АНАТОМИЧЕСКАЯ КАРТА":"筋肉解剖マップ","подходов за выбранный период":"選択期間のセット数","Упражнения":"エクササイズ","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"選択期間にこの筋肉の負荷記録はありません。","Грудь":"胸","Спина":"背中","Плечи":"肩","Бицепс":"上腕二頭筋","Трицепс":"上腕三頭筋","Квадрицепсы":"大腿四頭筋","Бицепс бедра":"ハムストリングス","Ягодицы":"臀部","Икры":"ふくらはぎ","Пресс":"腹筋","Предплечья":"前腕","Трапеции":"僧帽筋","Sternocostal head of pectoralis major muscle":"大胸筋胸肋部","Rectus femoris muscle":"大腿直筋","Выбрать другое упражнение":"別の種目を選択","Открыть статистику упражнения":"種目の統計を開く"},
 hi:{"АНАТОМИЧЕСКАЯ КАРТА":"मांसपेशियों का शारीरिक मानचित्र","подходов за выбранный период":"चुनी गई अवधि के सेट","Упражнения":"व्यायाम","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"चुनी गई अवधि में इस मांसपेशी के लिए कोई भार दर्ज नहीं है।","Грудь":"छाती","Спина":"पीठ","Плечи":"कंधे","Бицепс":"बाइसेप्स","Трицепс":"ट्राइसेप्स","Квадрицепсы":"क्वाड्रिसेप्स","Бицепс бедра":"हैमस्ट्रिंग","Ягодицы":"ग्लूट्स","Икры":"पिंडलियाँ","Пресс":"पेट","Предплечья":"अग्रबाहु","Трапеции":"ट्रैप्स","Sternocostal head of pectoralis major muscle":"पेक्टोरलिस मेजर का स्टर्नोकोस्टल भाग","Rectus femoris muscle":"रेक्टस फेमोरिस","Выбрать другое упражнение":"दूसरा व्यायाम चुनें","Открыть статистику упражнения":"व्यायाम आँकड़े खोलें"}
};

Object.keys(ANATOMY_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),ANATOMY_WORDS[k]));
const ANATOMY_COMMON_WORDS={
 en:{"Другие мышцы":"Other muscles","Мышца":"Muscle","Закрыть":"Close"},
 de:{"Другие мышцы":"Andere Muskeln","Мышца":"Muskel","Закрыть":"Schließen"},
 es:{"Другие мышцы":"Otros músculos","Мышца":"Músculo","Закрыть":"Cerrar"},
 fr:{"Другие мышцы":"Autres muscles","Мышца":"Muscle","Закрыть":"Fermer"},
 zh:{"Другие мышцы":"其他肌肉","Мышца":"肌肉","Закрыть":"关闭"},
 ja:{"Другие мышцы":"その他の筋肉","Мышца":"筋肉","Закрыть":"閉じる"},
 hi:{"Другие мышцы":"अन्य मांसपेशियाँ","Мышца":"मांसपेशी","Закрыть":"बंद करें"}
};
Object.keys(ANATOMY_COMMON_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),ANATOMY_COMMON_WORDS[k]));

const ACCOUNT_DELETE_WORDS={en:{"Удалить аккаунт":"Delete account","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"Permanently delete your account and all cloud training data? This action cannot be undone.","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"Your account and cloud data will be permanently deleted. Local data in this browser will also be cleared.","Отмена":"Cancel","Удалить навсегда":"Delete permanently","Удаление аккаунта…":"Deleting account…","Аккаунт удалён.":"Account deleted.","Не удалось удалить аккаунт. Попробуйте ещё раз.":"Could not delete account. Please try again."},de:{"Удалить аккаунт":"Konto löschen","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"Möchtest du dein Konto und alle Trainingsdaten in der Cloud dauerhaft löschen? Diese Aktion kann nicht rückgängig gemacht werden.","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"Dein Konto und deine Cloud-Daten werden dauerhaft gelöscht. Lokale Daten in diesem Browser werden ebenfalls entfernt.","Отмена":"Abbrechen","Удалить навсегда":"Endgültig löschen","Удаление аккаунта…":"Konto wird gelöscht…","Аккаунт удалён.":"Konto gelöscht.","Не удалось удалить аккаунт. Попробуйте ещё раз.":"Konto konnte nicht gelöscht werden. Bitte versuche es erneut."},es:{"Удалить аккаунт":"Eliminar cuenta","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"¿Eliminar permanentemente tu cuenta y todos tus datos de entrenamiento en la nube? Esta acción no se puede deshacer.","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"Tu cuenta y tus datos en la nube se eliminarán permanentemente. También se borrarán los datos locales de este navegador.","Отмена":"Cancelar","Удалить навсегда":"Eliminar definitivamente","Удаление аккаунта…":"Eliminando cuenta…","Аккаунт удалён.":"Cuenta eliminada.","Не удалось удалить аккаунт. Попробуйте ещё раз.":"No se pudo eliminar la cuenta. Inténtalo de nuevo."},fr:{"Удалить аккаунт":"Supprimer le compte","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"Supprimer définitivement votre compte et toutes vos données d’entraînement dans le cloud ? Cette action est irréversible.","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"Votre compte et vos données cloud seront définitivement supprimés. Les données locales de ce navigateur seront également effacées.","Отмена":"Annuler","Удалить навсегда":"Supprimer définitivement","Удаление аккаунта…":"Suppression du compte…","Аккаунт удалён.":"Compte supprimé.","Не удалось удалить аккаунт. Попробуйте ещё раз.":"Impossible de supprimer le compte. Veuillez réessayer."},zh:{"Удалить аккаунт":"删除账户","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"确定要永久删除账户和云端的所有训练数据吗？此操作无法撤销。","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"你的账户和云端数据将被永久删除。此浏览器中的本地数据也会被清除。","Отмена":"取消","Удалить навсегда":"永久删除","Удаление аккаунта…":"正在删除账户…","Аккаунт удалён.":"账户已删除。","Не удалось удалить аккаунт. Попробуйте ещё раз.":"无法删除账户，请重试。"},ja:{"Удалить аккаунт":"アカウントを削除","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"アカウントとクラウド上のすべてのトレーニングデータを完全に削除しますか？この操作は取り消せません。","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"アカウントとクラウドデータは完全に削除されます。このブラウザーのローカルデータも消去されます。","Отмена":"キャンセル","Удалить навсегда":"完全に削除","Удаление аккаунта…":"アカウントを削除しています…","Аккаунт удалён.":"アカウントを削除しました。","Не удалось удалить аккаунт. Попробуйте ещё раз.":"アカウントを削除できませんでした。もう一度お試しください。"},hi:{"Удалить аккаунт":"खाता हटाएँ","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"क्या आप अपना खाता और क्लाउड में मौजूद सभी प्रशिक्षण डेटा स्थायी रूप से हटाना चाहते हैं? यह कार्रवाई वापस नहीं की जा सकती।","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"आपका खाता और क्लाउड डेटा स्थायी रूप से हट जाएगा। इस ब्राउज़र का स्थानीय डेटा भी साफ़ कर दिया जाएगा।","Отмена":"रद्द करें","Удалить навсегда":"स्थायी रूप से हटाएँ","Удаление аккаунта…":"खाता हटाया जा रहा है…","Аккаунт удалён.":"खाता हटा दिया गया।","Не удалось удалить аккаунт. Попробуйте ещё раз.":"खाता नहीं हटाया जा सका। कृपया फिर से प्रयास करें।"},ru:{"Удалить аккаунт":"Удалить аккаунт","Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.":"Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.","Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.":"Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.","Отмена":"Отмена","Удалить навсегда":"Удалить навсегда","Удаление аккаунта…":"Удаление аккаунта…","Аккаунт удалён.":"Аккаунт удалён.","Не удалось удалить аккаунт. Попробуйте ещё раз.":"Не удалось удалить аккаунт. Попробуйте ещё раз."}};
Object.keys(ACCOUNT_DELETE_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),ACCOUNT_DELETE_WORDS[k]));
const EXERCISE_WORDS={"en":{"Жим штанги лёжа":"Bench press","Жим гантелей лёжа":"Dumbbell bench press","Жим штанги на наклонной скамье":"Incline barbell press","Отжимания от пола":"Push-ups","Сведение рук в тренажёре «бабочка»":"Pec deck","Становая тяга":"Deadlift","Подтягивания":"Pull-ups","Тяга штанги в наклоне":"Bent-over barbell row","Тяга гантели в наклоне":"Bent-over dumbbell row","Тяга верхнего блока к груди":"Lat pulldown","Тяга нижнего блока к поясу":"Seated cable row","Присед со штангой":"Barbell squat","Жим ногами":"Leg press","Выпады с гантелями":"Dumbbell lunges","Разгибание ног в тренажёре":"Leg extension","Сгибание ног в тренажёре":"Leg curl","Румынская тяга":"Romanian deadlift","Подъём на носки стоя":"Standing calf raise","Жим штанги стоя":"Standing barbell overhead press","Жим гантелей сидя":"Seated dumbbell shoulder press","Махи гантелей в стороны":"Dumbbell lateral raise","Подъём штанги на бицепс":"Barbell curl","Сгибание рук с гантелями":"Dumbbell curl","Разгибание рук на верхнем блоке":"Cable triceps pushdown","Французский жим лёжа":"Lying triceps extension","Отжимания на брусьях":"Dips","Скручивания":"Crunches","Планка":"Plank","Подъём ног в висе":"Hanging leg raise","Стоп":"Stop","вс":"Sun","пн":"Mon","вт":"Tue","ср":"Wed","чт":"Thu","пт":"Fri","сб":"Sat"},"de":{"Жим штанги лёжа":"Bankdrücken","Жим гантелей лёжа":"Bankdrücken mit Kurzhanteln","Жим штанги на наклонной скамье":"Schrägbankdrücken mit Langhantel","Отжимания от пола":"Liegestütze","Сведение рук в тренажёре «бабочка»":"Butterfly-Maschine","Становая тяга":"Kreuzheben","Подтягивания":"Klimmzüge","Тяга штанги в наклоне":"Langhantelrudern vorgebeugt","Тяга гантели в наклоне":"Kurzhantelrudern vorgebeugt","Тяга верхнего блока к груди":"Latzug zur Brust","Тяга нижнего блока к поясу":"Sitzendes Kabelrudern","Присед со штангой":"Kniebeuge mit Langhantel","Жим ногами":"Beinpresse","Выпады с гантелями":"Ausfallschritte mit Kurzhanteln","Разгибание ног в тренажёре":"Beinstrecken","Сгибание ног в тренажёре":"Beinbeugen","Румынская тяга":"Rumänisches Kreuzheben","Подъём на носки стоя":"Wadenheben im Stehen","Жим штанги стоя":"Schulterdrücken mit Langhantel","Жим гантелей сидя":"Schulterdrücken mit Kurzhanteln im Sitzen","Махи гантелей в стороны":"Seitheben mit Kurzhanteln","Подъём штанги на бицепс":"Langhantelcurl","Сгибание рук с гантелями":"Kurzhantelcurl","Разгибание рук на верхнем блоке":"Trizepsdrücken am Kabel","Французский жим лёжа":"Französisches Drücken im Liegen","Отжимания на брусьях":"Dips","Скручивания":"Crunches","Планка":"Plank","Подъём ног в висе":"Beinheben im Hang","Стоп":"Stopp","вс":"So","пн":"Mo","вт":"Di","ср":"Mi","чт":"Do","пт":"Fr","сб":"Sa"},"es":{"Жим штанги лёжа":"Press de banca","Жим гантелей лёжа":"Press de banca con mancuernas","Жим штанги на наклонной скамье":"Press inclinado con barra","Отжимания от пола":"Flexiones","Сведение рук в тренажёре «бабочка»":"Aperturas en máquina","Становая тяга":"Peso muerto","Подтягивания":"Dominadas","Тяга штанги в наклоне":"Remo con barra inclinado","Тяга гантели в наклоне":"Remo con mancuerna inclinado","Тяга верхнего блока к груди":"Jalón al pecho","Тяга нижнего блока к поясу":"Remo en polea baja","Присед со штангой":"Sentadilla con barra","Жим ногами":"Prensa de piernas","Выпады с гантелями":"Zancadas con mancuernas","Разгибание ног в тренажёре":"Extensión de piernas","Сгибание ног в тренажёре":"Curl de piernas","Румынская тяга":"Peso muerto rumano","Подъём на носки стоя":"Elevación de gemelos de pie","Жим штанги стоя":"Press militar con barra","Жим гантелей сидя":"Press de hombros sentado con mancuernas","Махи гантелей в стороны":"Elevaciones laterales con mancuernas","Подъём штанги на бицепс":"Curl con barra","Сгибание рук с гантелями":"Curl con mancuernas","Разгибание рук на верхнем блоке":"Extensión de tríceps en polea","Французский жим лёжа":"Extensión de tríceps tumbado","Отжимания на брусьях":"Fondos","Скручивания":"Abdominales","Планка":"Plancha","Подъём ног в висе":"Elevación de piernas colgado","Стоп":"Detener","вс":"dom","пн":"lun","вт":"mar","ср":"mié","чт":"jue","пт":"vie","сб":"sáb"},"fr":{"Жим штанги лёжа":"Développé couché","Жим гантелей лёжа":"Développé couché avec haltères","Жим штанги на наклонной скамье":"Développé incliné à la barre","Отжимания от пола":"Pompes","Сведение рук в тренажёре «бабочка»":"Pec deck","Становая тяга":"Soulevé de terre","Подтягивания":"Tractions","Тяга штанги в наклоне":"Rowing barre buste penché","Тяга гантели в наклоне":"Rowing haltère buste penché","Тяга верхнего блока к груди":"Tirage vertical","Тяга нижнего блока к поясу":"Tirage horizontal à la poulie","Присед со штангой":"Squat avec barre","Жим ногами":"Presse à jambes","Выпады с гантелями":"Fentes avec haltères","Разгибание ног в тренажёре":"Extension des jambes","Сгибание ног в тренажёре":"Curl des jambes","Румынская тяга":"Soulevé de terre roumain","Подъём на носки стоя":"Mollets debout","Жим штанги стоя":"Développé militaire","Жим гантелей сидя":"Développé épaules assis avec haltères","Махи гантелей в стороны":"Élévations latérales avec haltères","Подъём штанги на бицепс":"Curl barre","Сгибание рук с гантелями":"Curl haltères","Разгибание рук на верхнем блоке":"Extension triceps à la poulie","Французский жим лёжа":"Extension triceps allongé","Отжимания на брусьях":"Dips","Скручивания":"Crunchs","Планка":"Gainage","Подъём ног в висе":"Relevé de jambes suspendu","Стоп":"Arrêter","вс":"dim","пн":"lun","вт":"mar","ср":"mer","чт":"jeu","пт":"ven","сб":"sam"},"zh":{"Жим штанги лёжа":"杠铃卧推","Жим гантелей лёжа":"哑铃卧推","Жим штанги на наклонной скамье":"上斜杠铃卧推","Отжимания от пола":"俯卧撑","Сведение рук в тренажёре «бабочка»":"蝴蝶机夹胸","Становая тяга":"硬拉","Подтягивания":"引体向上","Тяга штанги в наклоне":"俯身杠铃划船","Тяга гантели в наклоне":"俯身单臂哑铃划船","Тяга верхнего блока к груди":"高位下拉","Тяга нижнего блока к поясу":"坐姿绳索划船","Присед со штангой":"杠铃深蹲","Жим ногами":"腿举","Выпады с гантелями":"哑铃弓步","Разгибание ног в тренажёре":"腿屈伸","Сгибание ног в тренажёре":"腿弯举","Румынская тяга":"罗马尼亚硬拉","Подъём на носки стоя":"站姿提踵","Жим штанги стоя":"站姿杠铃推举","Жим гантелей сидя":"坐姿哑铃推举","Махи гантелей в стороны":"哑铃侧平举","Подъём штанги на бицепс":"杠铃弯举","Сгибание рук с гантелями":"哑铃弯举","Разгибание рук на верхнем блоке":"绳索下压","Французский жим лёжа":"仰卧臂屈伸","Отжимания на брусьях":"双杠臂屈伸","Скручивания":"卷腹","Планка":"平板支撑","Подъём ног в висе":"悬垂举腿","Стоп":"停止","вс":"日","пн":"一","вт":"二","ср":"三","чт":"四","пт":"五","сб":"六"},"ja":{"Жим штанги лёжа":"ベンチプレス","Жим гантелей лёжа":"ダンベルベンチプレス","Жим штанги на наклонной скамье":"インクラインバーベルプレス","Отжимания от пола":"腕立て伏せ","Сведение рук в тренажёре «бабочка»":"ペックデック","Становая тяга":"デッドリフト","Подтягивания":"懸垂","Тяга штанги в наклоне":"ベントオーバーバーベルロー","Тяга гантели в наклоне":"ワンハンドダンベルロー","Тяга верхнего блока к груди":"ラットプルダウン","Тяга нижнего блока к поясу":"シーテッドケーブルロー","Присед со штангой":"バーベルスクワット","Жим ногами":"レッグプレス","Выпады с гантелями":"ダンベルランジ","Разгибание ног в тренажёре":"レッグエクステンション","Сгибание ног в тренажёре":"レッグカール","Румынская тяга":"ルーマニアンデッドリフト","Подъём на носки стоя":"スタンディングカーフレイズ","Жим штанги стоя":"スタンディングバーベルショルダープレス","Жим гантелей сидя":"シーテッドダンベルショルダープレス","Махи гантелей в стороны":"ダンベルサイドレイズ","Подъём штанги на бицепс":"バーベルカール","Сгибание рук с гантелями":"ダンベルカール","Разгибание рук на верхнем блоке":"ケーブルプレスダウン","Французский жим лёжа":"ライイングトライセプスエクステンション","Отжимания на брусьях":"ディップス","Скручивания":"クランチ","Планка":"プランク","Подъём ног в висе":"ハンギングレッグレイズ","Стоп":"停止","вс":"日","пн":"月","вт":"火","ср":"水","чт":"木","пт":"金","сб":"土"},"hi":{"Жим штанги лёжа":"बारबेल बेंच प्रेस","Жим гантелей лёжа":"डम्बल बेंच प्रेस","Жим штанги на наклонной скамье":"इन्क्लाइन बारबेल प्रेस","Отжимания от пола":"पुश-अप्स","Сведение рук в тренажёре «бабочка»":"पेक डेक","Становая тяга":"डेडलिफ्ट","Подтягивания":"पुल-अप्स","Тяга штанги в наклоне":"बेंट-ओवर बारबेल रो","Тяга гантели в наклоне":"बेंट-ओवर डम्बल रो","Тяга верхнего блока к груди":"लैट पुलडाउन","Тяга нижнего блока к поясу":"सीटेड केबल रो","Присед со штангой":"बारबेल स्क्वाट","Жим ногами":"लेग प्रेस","Выпады с гантелями":"डम्बल लंज","Разгибание ног в тренажёре":"लेग एक्सटेंशन","Сгибание ног в тренажёре":"लेग कर्ल","Румынская тяга":"रोमानियन डेडलिफ्ट","Подъём на носки стоя":"स्टैंडिंग काफ रेज़","Жим штанги стоя":"स्टैंडिंग बारबेल ओवरहेड प्रेस","Жим гантелей сидя":"सीटेड डम्बल शोल्डर प्रेस","Махи гантелей в стороны":"डम्बल लेटरल रेज़","Подъём штанги на бицепс":"बारबेल कर्ल","Сгибание рук с гантелями":"डम्बल कर्ल","Разгибание рук на верхнем блоке":"केबल ट्राइसेप्स पुशडाउन","Французский жим лёжа":"लाइंग ट्राइसेप्स एक्सटेंशन","Отжимания на брусьях":"डिप्स","Скручивания":"क्रंचेस","Планка":"प्लैंक","Подъём ног в висе":"हैंगिंग लेग रेज़","Стоп":"रोकें","вс":"रवि","пн":"सोम","вт":"मंगल","ср":"बुध","чт":"गुरु","пт":"शुक्र","сб":"शनि"}};
Object.keys(EXERCISE_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),EXERCISE_WORDS[k]));

// Localized anatomy interface and common named structures from the 3D atlas.
const ANATOMY_UI_WORDS={
en:{"Анатомическая карта":"Anatomy map","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"3D muscle model · select an area to view its training load","Меньше → больше":"Lower → higher","АНАТОМИЧЕСКАЯ КАРТА":"ANATOMY MAP","подходов за выбранный период":"sets in selected period","Упражнения":"Exercises","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"No load recorded for this muscle in the selected period.","Другие мышцы":"Other muscles","Грудь":"Chest","Спина":"Back","Плечи":"Shoulders","Бицепс":"Biceps","Трицепс":"Triceps","Квадрицепсы":"Quadriceps","Бицепс бедра":"Hamstrings","Ягодицы":"Glutes","Икры":"Calves","Пресс":"Abs","Предплечья":"Forearms","Трапеции":"Traps"},
de:{"Анатомическая карта":"Anatomiekarte","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"3D-Muskelmodell · wähle einen Bereich, um die Belastung zu sehen","Меньше → больше":"Weniger → mehr","АНАТОМИЧЕСКАЯ КАРТА":"ANATOMIEKARTE","подходов за выбранный период":"Sätze im ausgewählten Zeitraum","Упражнения":"Übungen","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"Für diesen Muskel wurde im ausgewählten Zeitraum keine Belastung erfasst.","Другие мышцы":"Andere Muskeln","Грудь":"Brust","Спина":"Rücken","Плечи":"Schultern","Бицепс":"Bizeps","Трицепс":"Trizeps","Квадрицепсы":"Quadrizeps","Бицепс бедра":"Beinbeuger","Ягодицы":"Gesäß","Икры":"Waden","Пресс":"Bauch","Предплечья":"Unterarme","Трапеции":"Trapezmuskel"},
es:{"Анатомическая карта":"Mapa anatómico","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"Modelo muscular 3D · selecciona una zona para ver la carga","Меньше → больше":"Menos → más","АНАТОМИЧЕСКАЯ КАРТА":"MAPA ANATÓMICO","подходов за выбранный период":"series en el período seleccionado","Упражнения":"Ejercicios","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"No se registró carga para este músculo en el período seleccionado.","Другие мышцы":"Otros músculos","Грудь":"Pecho","Спина":"Espalda","Плечи":"Hombros","Бицепс":"Bíceps","Трицепс":"Tríceps","Квадрицепсы":"Cuádriceps","Бицепс бедра":"Isquiotibiales","Ягодицы":"Glúteos","Икры":"Pantorrillas","Пресс":"Abdominales","Предплечья":"Antebrazos","Трапеции":"Trapecios"},
fr:{"Анатомическая карта":"Carte anatomique","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"Modèle musculaire 3D · sélectionnez une zone pour voir la charge","Меньше → больше":"Moins → plus","АНАТОМИЧЕСКАЯ КАРТА":"CARTE ANATOMIQUE","подходов за выбранный период":"séries sur la période sélectionnée","Упражнения":"Exercices","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"Aucune charge enregistrée pour ce muscle sur la période sélectionnée.","Другие мышцы":"Autres muscles","Грудь":"Poitrine","Спина":"Dos","Плечи":"Épaules","Бицепс":"Biceps","Трицепс":"Triceps","Квадрицепсы":"Quadriceps","Бицепс бедра":"Ischio-jambiers","Ягодицы":"Fessiers","Икры":"Mollets","Пресс":"Abdominaux","Предплечья":"Avant-bras","Трапеции":"Trapèzes"},
zh:{"Анатомическая карта":"肌肉解剖图","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"3D 肌肉模型 · 选择部位查看训练负荷","Меньше → больше":"较少 → 较多","АНАТОМИЧЕСКАЯ КАРТА":"肌肉解剖图","подходов за выбранный период":"所选时间段的组数","Упражнения":"训练动作","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"所选时间段内没有该肌肉的训练记录。","Другие мышцы":"其他肌肉","Грудь":"胸部","Спина":"背部","Плечи":"肩部","Бицепс":"肱二头肌","Трицепс":"肱三头肌","Квадрицепсы":"股四头肌","Бицепс бедра":"腘绳肌","Ягодицы":"臀肌","Икры":"小腿","Пресс":"腹肌","Предплечья":"前臂","Трапеции":"斜方肌"},
ja:{"Анатомическая карта":"筋肉解剖マップ","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"3D筋肉モデル · 部位を選択して負荷を表示","Меньше → больше":"少ない → 多い","АНАТОМИЧЕСКАЯ КАРТА":"筋肉解剖マップ","подходов за выбранный период":"選択期間のセット数","Упражнения":"エクササイズ","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"選択期間にこの筋肉の負荷記録はありません。","Другие мышцы":"その他の筋肉","Грудь":"胸","Спина":"背中","Плечи":"肩","Бицепс":"上腕二頭筋","Трицепс":"上腕三頭筋","Квадрицепсы":"大腿四頭筋","Бицепс бедра":"ハムストリングス","Ягодицы":"臀筋","Икры":"ふくらはぎ","Пресс":"腹筋","Предплечья":"前腕","Трапеции":"僧帽筋"},
hi:{"Анатомическая карта":"मांसपेशियों का मानचित्र","Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку":"3D मांसपेशी मॉडल · प्रशिक्षण भार देखने के लिए भाग चुनें","Меньше → больше":"कम → अधिक","АНАТОМИЧЕСКАЯ КАРТА":"मांसपेशियों का मानचित्र","подходов за выбранный период":"चुनी अवधि में सेट","Упражнения":"व्यायाम","За выбранный период нагрузка на эту мышцу не зарегистрирована.":"चुनी अवधि में इस मांसपेशी का कोई रिकॉर्ड नहीं है।","Другие мышцы":"अन्य मांसपेशियाँ","Грудь":"छाती","Спина":"पीठ","Плечи":"कंधे","Бицепс":"बाइसेप्स","Трицепс":"ट्राइसेप्स","Квадрицепсы":"क्वाड्रिसेप्स","Бицепс бедра":"हैमस्ट्रिंग","Ягодицы":"ग्लूट्स","Икры":"पिंडलियाँ","Пресс":"पेट","Предплечья":"अग्रबाहु","Трапеции":"ट्रैप्स"}
};
Object.keys(ANATOMY_UI_WORDS).forEach(k=>Object.assign(WORDS[k]||(WORDS[k]={}),ANATOMY_UI_WORDS[k]));
const MUSCLE_LABELS={
"vastus medialis muscle":{ru:"Медиальная широкая мышца бедра",en:"Vastus medialis",de:"Musculus vastus medialis",es:"Vasto medial",fr:"Vaste médial",zh:"股内侧肌",ja:"内側広筋",hi:"वास्टस मेडियालिस"},
"vastus lateralis muscle":{ru:"Латеральная широкая мышца бедра",en:"Vastus lateralis",de:"Musculus vastus lateralis",es:"Vasto lateral",fr:"Vaste latéral",zh:"股外侧肌",ja:"外側広筋",hi:"वास्टस लैटरैलिस"},
"rectus femoris muscle":{ru:"Прямая мышца бедра",en:"Rectus femoris",de:"Musculus rectus femoris",es:"Recto femoral",fr:"Droit fémoral",zh:"股直肌",ja:"大腿直筋",hi:"रेक्टस फेमोरिस"},
"sternocostal head of pectoralis major muscle":{ru:"Грудинно-рёберная часть большой грудной мышцы",en:"Sternocostal head of pectoralis major",de:"Sternokostaler Teil des großen Brustmuskels",es:"Cabeza esternocostal del pectoral mayor",fr:"Chef sterno-costal du grand pectoral",zh:"胸大肌胸肋部",ja:"大胸筋胸肋部",hi:"पेक्टोरालिस मेजर का स्टर्नोकोस्टल भाग"},
"clavicular head of pectoralis major muscle":{ru:"Ключичная часть большой грудной мышцы",en:"Clavicular head of pectoralis major",de:"Klavikularer Teil des großen Brustmuskels",es:"Cabeza clavicular del pectoral mayor",fr:"Chef claviculaire du grand pectoral",zh:"胸大肌锁骨部",ja:"大胸筋鎖骨部",hi:"पेक्टोरालिस मेजर का क्लैविक्युलर भाग"},
"pectoralis major muscle":{ru:"Большая грудная мышца",en:"Pectoralis major",de:"Großer Brustmuskel",es:"Pectoral mayor",fr:"Grand pectoral",zh:"胸大肌",ja:"大胸筋",hi:"पेक्टोरालис मेजर"},
"latissimus dorsi muscle":{ru:"Широчайшая мышца спины",en:"Latissimus dorsi",de:"Breitester Rückenmuskel",es:"Dorsal ancho",fr:"Grand dorsal",zh:"背阔肌",ja:"広背筋",hi:"लैटिसिमस डॉर्सी"},
"trapezius muscle":{ru:"Трапециевидная мышца",en:"Trapezius",de:"Kapuzenmuskel",es:"Trapecio",fr:"Trapèze",zh:"斜方肌",ja:"僧帽筋",hi:"ट्रेपेज़ियस"},
"deltoid muscle":{ru:"Дельтовидная мышца",en:"Deltoid",de:"Deltamuskel",es:"Deltoides",fr:"Deltoïde",zh:"三角肌",ja:"三角筋",hi:"डेल्टॉइड"},
"biceps brachii muscle":{ru:"Двуглавая мышца плеча",en:"Biceps brachii",de:"Bizeps",es:"Bíceps braquial",fr:"Biceps brachial",zh:"肱二头肌",ja:"上腕二頭筋",hi:"बाइसेप्स ब्राची"},
"triceps brachii muscle":{ru:"Трёхглавая мышца плеча",en:"Triceps brachii",de:"Trizeps",es:"Tríceps braquial",fr:"Triceps brachial",zh:"肱三頭筋",ja:"上腕三頭筋",hi:"ट्राइसेप्स ब्राची"},
"gluteus maximus muscle":{ru:"Большая ягодичная мышца",en:"Gluteus maximus",de:"Großer Gesäßmuskel",es:"Glúteo mayor",fr:"Grand fessier",zh:"臀大肌",ja:"大殿筋",hi:"ग्लूटियस मैक्सिमस"},
"gastrocnemius muscle":{ru:"Икроножная мышца",en:"Gastrocnemius",de:"Zwillingswadenmuskel",es:"Gastrocnemio",fr:"Gastrocnémien",zh:"腓肠肌",ja:"腓腹筋",hi:"गैस्ट्रोक्नेमियस"},
"soleus muscle":{ru:"Камбаловидная мышца",en:"Soleus",de:"Musculus soleus",es:"Sóleo",fr:"Soléaire",zh:"比目鱼肌",ja:"ヒラメ筋",hi:"सोलियस"}
,"vastus intermedius muscle":{ru:"Промежуточная широкая мышца бедра",en:"Vastus intermedius",de:"Musculus vastus intermedius",es:"Vasto intermedio",fr:"Vaste intermédiaire",zh:"股中间肌",ja:"中間広筋",hi:"वास्टस इंटरमीडियस"}
,"biceps femoris muscle":{ru:"Двуглавая мышца бедра",en:"Biceps femoris",de:"Musculus biceps femoris",es:"Bíceps femoral",fr:"Biceps fémoral",zh:"股二头肌",ja:"大腿二頭筋",hi:"बाइसेप्स फेमोरिस"}
,"semitendinosus muscle":{ru:"Полусухожильная мышца",en:"Semitendinosus",de:"半腱肌",es:"Semitendinoso",fr:"Semi-tendineux",zh:"半腱肌",ja:"半腱様筋",hi:"सेमिटेंडिनोसस"}
,"semimembranosus muscle":{ru:"Полуперепончатая мышца",en:"Semimembranosus",de:"Musculus semimembranosus",es:"Semimembranoso",fr:"Semi-membraneux",zh:"半膜肌",ja:"半膜様筋",hi:"सेमिमेम्ब्रेनोसस"}
,"gluteus medius muscle":{ru:"Средняя ягодичная мышца",en:"Gluteus medius",de:"Mittlerer Gesäßmuskel",es:"Glúteo medio",fr:"Moyen fessier",zh:"臀中肌",ja:"中殿筋",hi:"ग्लूटियस मेडियस"}
,"gluteus minimus muscle":{ru:"Малая ягодичная мышца",en:"Gluteus minimus",de:"Kleiner Gesäßmuskel",es:"Glúteo menor",fr:"Petit fessier",zh:"臀小肌",ja:"小殿筋",hi:"ग्लूटियस मिनिमस"}
,"tibialis anterior muscle":{ru:"Передняя большеберцовая мышца",en:"Tibialis anterior",de:"Vorderer Schienbeinmuskel",es:"Tibial anterior",fr:"Tibial antérieur",zh:"胫骨前肌",ja:"前脛骨筋",hi:"टिबियलिस एंटीरियर"}
,"fibularis longus muscle":{ru:"Длинная малоберцовая мышца",en:"Fibularis longus",de:"Langer Wadenbeinmuskel",es:"Peroneo largo",fr:"Long fibulaire",zh:"腓骨长肌",ja:"長腓骨筋",hi:"फिबुलारिस लॉन्गस"}
,"fibularis brevis muscle":{ru:"Короткая малоберцовая мышца",en:"Fibularis brevis",de:"Kurzer Wadenbeinmuskel",es:"Peroneo corto",fr:"Court fibulaire",zh:"腓骨短肌",ja:"短腓骨筋",hi:"फिबुलारिस ब्रेविस"}
,"sartorius muscle":{ru:"Портняжная мышца",en:"Sartorius",de:"Schneidermuskel",es:"Sartorio",fr:"Sartorius",zh:"缝匠肌",ja:"縫工筋",hi:"सार्टोरियस"}
,"gracilis muscle":{ru:"Тонкая мышца",en:"Gracilis",de:"Musculus gracilis",es:"Grácil",fr:"Grêle",zh:"股薄肌",ja:"薄筋",hi:"ग्रैसिलिस"}
,"adductor longus muscle":{ru:"Длинная приводящая мышца",en:"Adductor longus",de:"Langer Adduktor",es:"Aductor largo",fr:"Long adducteur",zh:"长收肌",ja:"長内転筋",hi:"एडक्टर लॉन्गस"}
,"adductor brevis muscle":{ru:"Короткая приводящая мышца",en:"Adductor brevis",de:"Kurzer Adduktor",es:"Aductor corto",fr:"Court adducteur",zh:"短收肌",ja:"短内転筋",hi:"एडक्टर ब्रेविस"}
,"adductor magnus muscle":{ru:"Большая приводящая мышца",en:"Adductor magnus",de:"Großer Adduktor",es:"Aductor mayor",fr:"Grand adducteur",zh:"大收肌",ja:"大内転筋",hi:"एडक्टर मैग्नस"}
,"pectineus muscle":{ru:"Гребенчатая мышца",en:"Pectineus",de:"Musculus pectineus",es:"Pectíneo",fr:"Pectiné",zh:"耻骨肌",ja:"恥骨筋",hi:"पेक्टिनियस"}
,"iliopsoas muscle":{ru:"Подвздошно-поясничная мышца",en:"Iliopsoas",de:"Iliopsoas",es:"Iliopsoas",fr:"Ilio-psoas",zh:"髂腰肌",ja:"腸腰筋",hi:"इलियोप्सोआस"}
,"rectus abdominis muscle":{ru:"Прямая мышца живота",en:"Rectus abdominis",de:"Gerader Bauchmuskel",es:"Recto abdominal",fr:"Droit de l’abdomen",zh:"腹直肌",ja:"腹直筋",hi:"रेक्टस एब्डोमिनिस"}
,"external oblique muscle":{ru:"Наружная косая мышца живота",en:"External oblique",de:"Äußerer schräger Bauchmuskel",es:"Oblicuo externo",fr:"Oblique externe",zh:"腹外斜肌",ja:"外腹斜筋",hi:"एक्सटर्नल ओब्लिक"}
,"internal oblique muscle":{ru:"Внутренняя косая мышца живота",en:"Internal oblique",de:"Innerer schräger Bauchmuskel",es:"Oblicuo interno",fr:"Oblique interne",zh:"腹内斜肌",ja:"内腹斜筋",hi:"इंटरनल ओब्लिक"}
,"erector spinae muscle":{ru:"Мышца, выпрямляющая позвоночник",en:"Erector spinae",de:"Rückenstrecker",es:"Erectores espinales",fr:"Muscles érecteurs du rachis",zh:"竖脊肌",ja:"脊柱起立筋",hi:"इरेक्टर स्पाइनी"}
,"brachialis muscle":{ru:"Плечевая мышца",en:"Brachialis",de:"Musculus brachialis",es:"Braquial",fr:"Brachial",zh:"肱肌",ja:"上腕筋",hi:"ब्रैकियलिस"}
,"brachioradialis muscle":{ru:"Плечелучевая мышца",en:"Brachioradialis",de:"Oberarmspeichenmuskel",es:"Braquiorradial",fr:"Brachio-radial",zh:"肱桡肌",ja:"腕橈骨筋",hi:"ब्रैकियोरेडियलिस"}

};
const MUSCLE_TERM_RU=[["long head of","длинная головка"],["short head of","короткая головка"],["medial head of","медиальная головка"],["lateral head of","латеральная головка"],["sternocostal part of","грудинно-рёберная часть"],["clavicular part of","ключичная часть"],["iliocostalis","подвздошно-рёберная мышца"],["longissimus","длиннейшая мышца"],["spinalis","остистая мышца"],["multifidus","многораздельная мышца"],["quadratus lumborum","квадратная мышца поясницы"],["erector spinae","мышца, выпрямляющая позвоночник"],["sternocleidomastoid","грудино-ключично-сосцевидная мышца"],["pectoralis major","большая грудная мышца"],["pectoralis minor","малая грудная мышца"],["serratus anterior","передняя зубчатая мышца"],["latissimus dorsi","широчайшая мышца спины"],["teres major","большая круглая мышца"],["teres minor","малая круглая мышца"],["rhomboid major","большая ромбовидная мышца"],["rhomboid minor","малая ромбовидная мышца"],["levator scapulae","мышца, поднимающая лопатку"],["supraspinatus","надостная мышца"],["infraspinatus","подостная мышца"],["subscapularis","подлопаточная мышца"],["trapezius","трапециевидная мышца"],["deltoid","дельтовидная мышца"],["biceps brachii","двуглавая мышца плеча"],["triceps brachii","трёхглавая мышца плеча"],["brachioradialis","плечелучевая мышца"],["brachialis","плечевая мышца"],["coracobrachialis","клювовидно-плечевая мышца"],["vastus lateralis","латеральная широкая мышца бедра"],["vastus medialis","медиальная широкая мышца бедра"],["vastus intermedius","промежуточная широкая мышца бедра"],["rectus femoris","прямая мышца бедра"],["biceps femoris","двуглавая мышца бедра"],["semitendinosus","полусухожильная мышца"],["semimembranosus","полуперепончатая мышца"],["gluteus maximus","большая ягодичная мышца"],["gluteus medius","средняя ягодичная мышца"],["gluteus minimus","малая ягодичная мышца"],["tensor fasciae latae","напрягатель широкой фасции бедра"],["adductor magnus","большая приводящая мышца"],["adductor longus","длинная приводящая мышца"],["adductor brevis","короткая приводящая мышца"],["adductor minimus","малая приводящая мышца"],["obturator internus","внутренняя запирательная мышца"],["obturator externus","наружная запирательная мышца"],["quadratus femoris","квадратная мышца бедра"],["iliopsoas","подвздошно-поясничная мышца"],["iliacus","подвздошная мышца"],["psoas major","большая поясничная мышца"],["pectineus","гребенчатая мышца"],["sartorius","портняжная мышца"],["gracilis","тонкая мышца"],["gastrocnemius","икроножная мышца"],["soleus","камбаловидная мышца"],["plantaris","подошвенная мышца"],["tibialis anterior","передняя большеберцовая мышца"],["tibialis posterior","задняя большеберцовая мышца"],["fibularis longus","длинная малоберцовая мышца"],["fibularis brevis","короткая малоберцовая мышца"],["peroneus longus","длинная малоберцовая мышца"],["peroneus brevis","короткая малоберцовая мышца"],["popliteus","подколенная мышца"],["flexor hallucis longus","длинный сгибатель большого пальца стопы"],["flexor digitorum longus","длинный сгибатель пальцев стопы"],["extensor hallucis longus","длинный разгибатель большого пальца стопы"],["extensor digitorum longus","длинный разгибатель пальцев стопы"],["rectus abdominis","прямая мышца живота"],["transversus abdominis","поперечная мышца живота"],["external abdominal oblique","наружная косая мышца живота"],["internal abdominal oblique","внутренняя косая мышца живота"],["external oblique","наружная косая мышца живота"],["internal oblique","внутренняя косая мышца живота"],["sternohyoid","грудино-подъязычная мышца"],["omohyoid","лопаточно-подъязычная мышца"],["thyrohyoid","щито-подъязычная мышца"],["digastric","двубрюшная мышца"],["masseter","жевательная мышца"],["temporalis","височная мышца"],["platysma","подкожная мышца шеи"],["scalenus anterior","передняя лестничная мышца"],["scalenus medius","средняя лестничная мышца"],["scalenus posterior","задняя лестничная мышца"],["pronator teres","круглый пронатор"],["pronator quadratus","квадратный пронатор"],["supinator","супинатор"],["flexor carpi radialis","лучевой сгибатель запястья"],["flexor carpi ulnaris","локтевой сгибатель запястья"],["palmaris longus","длинная ладонная мышца"],["extensor carpi radialis longus","длинный лучевой разгибатель запястья"],["extensor carpi radialis brevis","короткий лучевой разгибатель запястья"],["extensor carpi ulnaris","локтевой разгибатель запястья"],["flexor digitorum superficialis","поверхностный сгибатель пальцев"],["flexor digitorum profundus","глубокий сгибатель пальцев"],["extensor digitorum","разгибатель пальцев"],["abductor pollicis longus","длинная мышца, отводящая большой палец"],["opponens pollicis","мышца, противопоставляющая большой палец"],["adductor pollicis","мышца, приводящая большой палец"],["lumbrical","червеобразная мышца"],["interosseous","межкостная мышца"],["sternocleidomastoid","грудино-ключично-сосцевидная мышца"],["longus colli","длинная мышца шеи"],["longus capitis","длинная мышца головы"],["splenius capitis","ременная мышца головы"],["splenius cervicis","ременная мышца шеи"],["semispinalis capitis","полуостистая мышца головы"],["semispinalis cervicis","полуостистая мышца шеи"],["rectus capitis posterior major","большая задняя прямая мышца головы"],["rectus capitis posterior minor","малая задняя прямая мышца головы"],["rectus capitis anterior","передняя прямая мышца головы"],["rectus capitis lateralis","боковая прямая мышца головы"],["obliquus capitis superior","верхняя косая мышца головы"],["obliquus capitis inferior","нижняя косая мышца головы"],["sternothyroid","грудино-щитовидная мышца"],["stylohyoid","шилоподъязычная мышца"],["mylohyoid","челюстно-подъязычная мышца"],["geniohyoid","подбородочно-подъязычная мышца"],["omohyoid","лопаточно-подъязычная мышца"],["sternohyoid","грудино-подъязычная мышца"],["thyrohyoid","щито-подъязычная мышца"],["popliteus","подколенная мышца"],["plantaris","подошвенная мышца"],["tibialis posterior","задняя большеберцовая мышца"],["flexor hallucis longus","длинный сгибатель большого пальца стопы"],["flexor digitorum longus","длинный сгибатель пальцев стопы"],["extensor hallucis longus","длинный разгибатель большого пальца стопы"],["extensor digitorum longus","длинный разгибатель пальцев стопы"],["tensor fasciae latae","напрягатель широкой фасции бедра"],["piriformis","грушевидная мышца"],["gemellus superior","верхняя близнецовая мышца"],["gemellus inferior","нижняя близнецовая мышца"],["obturator internus","внутренняя запирательная мышца"],["obturator externus","наружная запирательная мышца"],["quadratus femoris","квадратная мышца бедра"]];
const localizedMuscleLabel=(label,group)=>{
 const lang=S.settings.language||'ru',raw=String(label||'').trim(),key=raw.toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
 if(MUSCLE_LABELS[key])return MUSCLE_LABELS[key][lang]||MUSCLE_LABELS[key].en;
 if(lang==='ru'){
  let out=key.replace(/\b(left|right|l|r)\b/g,'').replace(/[().]/g,' ').replace(/\s+/g,' ').trim();
  for(const [en,ru] of MUSCLE_TERM_RU){
   let at=out.toLowerCase().indexOf(en);
   while(at!==-1){out=out.slice(0,at)+ru+out.slice(at+en.length);at=out.toLowerCase().indexOf(en,at+ru.length);}
  }
  out=out.replace(/\bthe\b|\bof\b|\bmuscles?\b/gi,' ').replace(/\s+/g,' ').trim();
  // Не показываем смешанное русско-английское название: если остались непереведённые латинские слова, используем русское название группы.
  if(/[a-z]/i.test(out))return group||'Мышца';
  if(out)return out.charAt(0).toUpperCase()+out.slice(1);
 }
 if(raw&&raw.toLowerCase()!=='muscle')return raw.replace(/\bmuscle\b/i,'').trim();
 return tr(group||'Мышца');
};

const unitToKg=value=>kilograms(value,S.settings.units);
const displayWeight=kg=>weightValue(kg,S.settings.units);
const weightUnit=()=>S.settings.units==='lb'?'lb':'кг';
const formatWeight=kg=>displayWeight(kg).toLocaleString(S.settings.language,{maximumFractionDigits:2})+' '+weightUnit();
const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){
 const theme=S.settings.theme==='system'?(systemTheme.matches?'dark':'light'):S.settings.theme;
 document.documentElement.dataset.theme=theme;
 document.querySelector('meta[name="theme-color"]').content=theme==='light'?'#ffffff':'#101113';
}
systemTheme.addEventListener('change',applyTheme);
applyTheme();
const uid=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2,9);
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const fd=s=>new Date(s+'T12:00').toLocaleDateString(({ru:'ru-RU',en:'en-US',de:'de-DE',zh:'zh-CN',ja:'ja-JP',fr:'fr-FR',hi:'hi-IN',es:'es-ES'})[S.settings.language]||'ru-RU',{day:'numeric',month:'short'});
const num=v=>{const n=parseFloat(String(v).replace(',','.'));return isFinite(n)&&n>0?n:0};
function h(t,a,...c){const e=document.createElement(t);for(const k in a||{}){const v=a[k];if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k==='class')e.className=v;else if(v!=null&&v!==false)e.setAttribute(k,v===true?'':(['placeholder','aria-label','title'].includes(k)&&typeof v==='string'?tr(v):v))}c.flat(9).forEach(x=>{if(x==null||x===false)return;e.append(x.nodeType?x:document.createTextNode(typeof x==='string'?tr(x):x))});return e}
let tab='plans',draft=null,sess=restoreSession(),sel=null,err='';
let fresh=false;const go=(t,showLibrary=false)=>{libraryOpen=showLibrary;tab=t;if(t==='profile')settingsOpen=false;err='';fresh=true;render();window.scrollTo(0,0)};
const e1=(w,r)=>w*(1+r/30);
function lastSets(ex,date=sess?.date||today()){
 const recent=exerciseHistory(S.logs,ex,date,sess,1)[0];
 if(recent)return recent.entry.sets.map(copySet);
 return ['Планка','Боковая планка'].includes(ex)?[{w:'',seconds:''}]:[{w:'',r:''}];
}
const progressionHint=feeling=>{if(feeling==='easy')return 'В прошлый раз было легко — попробуй добавить 1 повтор в одном-двух подходах. Если повторы уже даются уверенно, можно немного повысить вес.';if(feeling==='hard')return 'В прошлый раз было тяжело — пока не повышай вес. Сначала попробуй выполнить прошлый объём увереннее или немного сократи повторы.';if(feeling==='normal')return 'В прошлый раз нагрузка была комфортной — попробуй повторить результат и постепенно улучшить повторы.';return 'Ориентир: повтори прошлый результат и оцени сложность упражнения после подходов.'};

const EX=[
['Жим штанги лёжа','Грудь','Штанга','bench'],['Жим гантелей лёжа','Грудь','Гантели','dbbench'],['Жим штанги на наклонной скамье','Грудь','Штанга','incline'],['Жим гантелей на наклонной скамье','Грудь','Гантели','dbincline'],['Отжимания от пола','Грудь','Свой вес','pushup'],['Отжимания с широкой постановкой рук','Грудь','Свой вес','widepush'],['Сведение рук в тренажёре «бабочка»','Грудь','Тренажёр','pecdeck'],['Сведение рук в кроссовере','Грудь','Блок','crossover'],['Жим в тренажёре на грудь','Грудь','Тренажёр','chestmachine'],['Пуловер с гантелью','Спина','Гантели','pullover'],
['Становая тяга','Спина','Штанга','dead'],['Румынская тяга','Спина','Штанга','rdl'],['Подтягивания','Спина','Свой вес','pull'],['Подтягивания обратным хватом','Спина','Свой вес','chin'],['Тяга штанги в наклоне','Спина','Штанга','barrow'],['Тяга гантели в наклоне','Спина','Гантели','onerow'],['Тяга верхнего блока к груди','Спина','Блок','pulldown'],['Тяга верхнего блока узким хватом','Спина','Блок','closepulldown'],['Тяга нижнего блока к поясу','Спина','Блок','seatedrow'],['Тяга Т-грифа','Спина','Тренажёр','tbar'],['Шраги с гантелями','Спина','Гантели','shrug'],['Гиперэкстензия','Спина','Тренажёр','backext'],
['Присед со штангой','Ноги','Штанга','squat'],['Фронтальные приседания','Ноги','Штанга','frontsquat'],['Приседания с гантелью (гоблет)','Ноги','Гантели','goblet'],['Жим ногами','Ноги','Тренажёр','legpress'],['Выпады с гантелями','Ноги','Гантели','lunge'],['Болгарские выпады','Ноги','Гантели','bulgarian'],['Разгибание ног в тренажёре','Ноги','Тренажёр','legext'],['Сгибание ног лёжа','Ноги','Тренажёр','legcurl'],['Сгибание ног сидя','Ноги','Тренажёр','seatedcurl'],['Подъём на носки стоя','Ноги','Тренажёр','calf'],['Подъём на носки сидя','Ноги','Тренажёр','seatedcalf'],['Ягодичный мост','Ноги','Свой вес','bridge'],['Ягодичный мост со штангой','Ноги','Штанга','hipthrust'],['Отведение ноги назад в кроссовере','Ноги','Блок','kickback'],
['Жим штанги стоя','Плечи','Штанга','ohp'],['Жим гантелей сидя','Плечи','Гантели','dbpress'],['Жим Арнольда','Плечи','Гантели','arnold'],['Махи гантелей в стороны','Плечи','Гантели','lateral'],['Махи гантелями перед собой','Плечи','Гантели','frontraise'],['Разведение гантелей в наклоне','Плечи','Гантели','reardelt'],['Тяга каната к лицу','Плечи','Блок','facepull'],
['Подъём штанги на бицепс','Руки','Штанга','curl'],['Сгибание рук с гантелями','Руки','Гантели','dbcurl'],['Молотковые сгибания','Руки','Гантели','hammer'],['Сгибание рук на скамье Скотта','Руки','Штанга','preacher'],['Разгибание рук на верхнем блоке','Руки','Блок','pushdown'],['Разгибание рук из-за головы с гантелью','Руки','Гантели','overheadtri'],['Французский жим лёжа','Руки','Штанга','skullcrusher'],['Отжимания на брусьях','Руки','Свой вес','dips'],
['Скручивания','Пресс','Свой вес','crunch'],['Обратные скручивания','Пресс','Свой вес','reversecrunch'],['Планка','Пресс','Свой вес','plank'],['Боковая планка','Пресс','Свой вес','sideplank'],['Подъём ног в висе','Пресс','Свой вес','hangingraise'],['Подъём коленей в висе','Пресс','Свой вес','kneeraise'],['Русские скручивания','Пресс','Свой вес','russian'],['Скручивания на верхнем блоке','Пресс','Блок','cablecrunch'],['Dead bug («мёртвый жук»)','Пресс','Свой вес','deadbug'],['Велосипед','Пресс','Свой вес','bicycle']
].map(([n,g,e,p])=>({n,g,e,p}));
const EXM=Object.fromEntries(EX.map(x=>[x.n,x]));
/* Единая стилистика атласа: нейтральная фигура, оборудование и стрелка направления движения. */
const POSE={
bench:['M22 66H96M30 66V82M88 66V82','M35 49L62 49 76 58 70 70','M35 49L35 32','M24 27H82'],
dbbench:['M22 66H96M30 66V82M88 66V82','M35 49L62 49 76 58 70 70','M35 49L25 36M62 49L74 35','M22 33V43M18 38H26M70 32V42M66 37H74'],
incline:['M22 70L90 48M28 82L22 70M88 48V82','M39 47L62 43 76 55 70 69','M39 47L33 28','M24 25H82'],
dbincline:['M22 70L90 48M28 82L22 70M88 48V82','M39 47L62 43 76 55 70 69','M39 47L25 32M62 43L77 28','M20 29V39M16 34H24M73 24V34M69 29H77'],
pushup:['M20 72H100','M27 55L80 60 94 70 84 74','M27 55L24 69M80 60L78 73',''],
widepush:['M18 72H102','M27 55L80 60 94 70 84 74','M27 55L15 68M80 60L96 68',''],
pecdeck:['M48 30L48 58 40 78M48 58L58 78','M48 38L30 46M48 38L66 46','M30 46L22 36M66 46L74 36','M18 32V58M78 32V58'],
crossover:['M20 18V78M100 18V78','M50 28L50 58 42 78M50 58L58 78','M50 35L25 58M50 35L75 58','M20 18H100'],
chestmachine:['M28 72H92M36 72V82M84 72V82','M48 30L48 58 40 78M48 58L58 78','M48 38L30 48M48 38L66 48','M24 28V58M72 28V58'],
pullover:['M22 66H96M30 66V82M88 66V82','M35 49L62 49 76 58 70 70','M35 49L20 28','M16 24H26'],
dead:['M30 78H90','M42 36L68 48 72 65 66 78','M42 36L32 54','M24 64H86'],
rdl:['M30 78H90','M42 30L66 45 72 66 66 78','M42 30L32 50','M24 56H86'],
pull:['M22 12H98','M60 25L60 52 52 76M60 52L68 76','M60 28L43 14M60 28L77 14','M22 12V18M98 12V18'],
chin:['M22 12H98','M60 25L60 52 52 76M60 52L68 76','M60 28L43 14M60 28L77 14','M22 12V18M98 12V18'],
barrow:['M28 78H92','M38 34L70 48 76 68 70 78','M38 34L30 52','M26 52H82'],
onerow:['M18 68H75M25 68V80','M34 36L62 48 68 65 62 78','M34 36L22 56','M56 48L75 36'],
pulldown:['M22 10H98M60 10V18','M60 26L60 54 52 78M60 54L68 78','M60 30L42 50M60 30L78 50','M42 50L78 50'],
closepulldown:['M22 10H98M60 10V18','M60 26L60 54 52 78M60 54L68 78','M60 30L52 48M60 30L68 48','M52 48H68'],
seatedrow:['M16 72H100','M42 30L42 54 58 62 58 78','M42 34L25 48M58 42L78 48','M22 48H78'],
tbar:['M26 78H94','M42 34L68 48 72 66 66 78','M42 34L30 52','M30 54L78 40'],
shrug:['M60 22L60 52 52 78M60 52L68 78','M60 30L40 44M60 30L80 44','M34 42V54M86 42V54',''],
backext:['M20 72H100','M32 52L70 48 88 62','M32 52L25 66M70 48L78 30','M18 72V82'],
squat:['M60 22L55 48 72 56 62 78','M60 28L44 30','M38 26H82','M34 22H86'],
frontsquat:['M60 22L55 48 72 56 62 78','M60 28L44 30','M38 26H82','M34 22H86'],
goblet:['M60 22L55 48 72 56 62 78','M60 28L44 30','M48 34L60 44 72 34','M53 38H67'],
legpress:['M18 78L44 66 65 42 90 30','M35 70L50 58 60 70','M42 60L58 48','M78 22L96 44'],
lunge:['M60 22L60 48','M60 48L78 56 78 78','M60 48L40 62 34 78','M40 30L60 38'],
bulgarian:['M60 22L58 48','M58 48L78 60 78 78','M58 48L40 60 34 78','M20 60H44'],
legext:['M34 62H88M38 62V80','M46 30L46 58 68 58 88 48','M46 34L36 48','M88 48L96 48'],
legcurl:['M20 66H96','M30 58L70 58 88 58 80 40','M30 58L24 46','M80 40L90 30'],
seatedcurl:['M22 62H90M30 62V80','M42 30L42 56 68 56 78 68','M42 34L30 48','M78 68L88 58'],
calf:['M60 22L60 52 58 72 64 78','M60 28L46 30','M42 78H78','M36 20H84'],
seatedcalf:['M30 64H90M36 64V80','M48 30L48 56 64 62 70 78','M48 34L34 46','M60 60H82'],
bridge:['M20 72H100','M28 68L54 48 78 62 90 72','M28 68L24 78','M78 62L84 48'],
hipthrust:['M20 72H100','M28 68L54 48 78 62 90 72','M28 68L24 78','M32 42H78'],
kickback:['M22 76H96','M48 30L48 54 58 62 58 78','M48 34L34 48','M58 62L88 46'],
ohp:['M60 22L60 52 54 78M60 52L66 78','M60 30L44 12M60 30L76 12','M34 10H86','M30 6H90'],
dbpress:['M60 22L60 52 54 78M60 52L66 78','M60 30L44 20M60 30L76 20','M40 16V26M76 16V26',''],
arnold:['M60 22L60 52 54 78M60 52L66 78','M60 30L48 38M60 30L72 38','M44 34V44M76 34V44',''],
lateral:['M60 22L60 52 54 78M60 52L66 78','M60 30L30 48M60 30L90 48','M24 44V54M96 44V54',''],
frontraise:['M60 22L60 52 54 78M60 52L66 78','M60 30L42 10M60 30L78 10','M38 6V16M82 6V16',''],
reardelt:['M60 24L60 52 54 78M60 52L66 78','M60 30L30 48M60 30L90 48','M24 44V54M96 44V54',''],
facepull:['M18 12H30M18 12V78','M60 22L60 52 54 78M60 52L66 78','M60 30L42 34M60 30L78 34','M18 22L48 34'],
curl:['M60 22L60 52 54 78M60 52L66 78','M60 30L42 42 52 26','M48 20H58',''],
dbcurl:['M60 22L60 52 54 78M60 52L66 78','M60 30L42 42M60 30L78 42','M36 38V48M84 38V48',''],
hammer:['M60 22L60 52 54 78M60 52L66 78','M60 30L42 42M60 30L78 42','M36 36V50M84 36V50',''],
preacher:['M24 58H62L72 78','M60 24L60 52 54 78M60 52L66 78','M60 30L42 48','M22 56H52'],
pushdown:['M60 22L60 52 54 78M60 52L66 78','M60 30L48 44 54 58','M60 30L72 44 66 58','M78 8V54'],
overheadtri:['M60 22L60 52 54 78M60 52L66 78','M60 30L52 10M60 30L68 10','M48 8H72',''],
skullcrusher:['M22 66H96M30 66V82M88 66V82','M35 49L62 49 76 58 70 70','M62 49L52 28','M46 24H58'],
dips:['M30 48H90M34 48V80M86 48V80','M60 22L60 50 68 62 62 78','M60 28L44 44M60 28L76 44',''],
crunch:['M20 76H100','M30 72L50 54 70 62 84 76','M50 54L42 42',''],
reversecrunch:['M20 76H100','M30 72L50 54 70 62 84 76','M50 54L40 42',''],
plank:['M18 76H102','M28 58L84 62 98 76','M28 58L24 76M84 62L80 76',''],
sideplank:['M18 76H102','M30 60L80 60 92 72','M30 60L22 76M80 60L82 76',''],
hangingraise:['M22 12H98','M60 26L60 52 52 76M60 52L68 76','M60 28L42 14M60 28L78 14','M52 76L44 54M68 76L76 54'],
kneeraise:['M22 12H98','M60 26L60 52 52 76M60 52L68 76','M60 28L42 14M60 28L78 14','M52 76L48 58M68 76L72 58'],
russian:['M20 76H100','M48 36L58 58 78 70','M48 36L30 54','M76 58L90 48'],
cablecrunch:['M18 12V78','M60 24L60 52 52 78M60 52L68 78','M60 30L44 44M60 30L76 44','M18 12H38'],
deadbug:['M20 72H100','M34 50L60 50 78 62','M34 50L22 34M60 50L74 30','M78 62L92 42'],
bicycle:['M20 76H100','M30 70L52 52 74 62','M52 52L38 36M74 62L92 42','M38 36L24 48']
};
const P=Object.fromEntries(Object.entries(POSE).map(([k,v])=>[k,{h:[60,18],b:[v[1],v[2]],s:'<path d="'+v[0]+'"/>',e:v[3]?'<path d="'+v[3]+'"/>':''}]));
function pic(k){const p=P[k]||P.squat;return "<svg viewBox='0 0 120 90' aria-hidden='true' fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='M6 82H114' stroke='var(--line)' stroke-width='2'/><g stroke='var(--mut)' stroke-width='2'>"+(p.s||'')+"</g><g stroke='var(--ink)' stroke-width='4'><polyline points='50,25 60,42 60,60'/><polyline points='60,60 52,79'/><polyline points='60,60 70,79'/>"+p.b.map(l=>"<polyline points='"+l+"'/>").join('')+"<circle cx='60' cy='18' r='6' fill='var(--ink)'/></g><g stroke='var(--acc)' stroke-width='4'>"+(p.e||'')+"</g></svg>"}
function thumb(name,small){
 const exercise=Object.hasOwn(EXM,name)&&EXM[name];
 if(!exercise)return null;
 const wrapper=h('span',{class:'th'+(small?' sm':'')});
 const file=exerciseImages[exercise.p];
 if(file){
  wrapper.append(h('img',{src:'/images/exercises/'+file,alt:'',loading:'lazy',
   onerror:()=>wrapper.replaceChildren(icon('dumbbell'))}));
 }else wrapper.innerHTML=pic(exercise.p);
 return wrapper;
}
function exPicker(used,onPick){
 const open=()=>{
  const selected=new Set();
  const previous=S.logs.slice().reverse().flatMap(log=>log.entries.map(e=>e.ex));
  const custom=new Set([...previous,...S.workouts.flatMap(w=>w.ex)].filter(name=>!Object.hasOwn(EXM,name)));
  const q=h('input',{type:'search',placeholder:'Поиск упражнения','aria-label':'Поиск упражнения',maxlength:120});
  const g=h('select',{'aria-label':'Группа мышц'},['Все',...new Set(EX.map(x=>x.g))].map(x=>h('option',{value:x},x)));
  const list=h('div',{class:'exercise-results'});
  const submit=h('button',{class:'b p',disabled:true,onclick:()=>{
   modal.close();
   onPick([...selected]);
  }},'Добавить');
  const modal=h('dialog',{class:'workout-dialog exercise-picker','aria-label':'Добавить упражнение'},
   h('div',{class:'tool-heading'},h('h2',{class:'grow'},'Добавить упражнение'),
    h('button',{class:'tool-close','aria-label':'Закрыть',onclick:()=>modal.close()},icon('close'))),
   h('div',{class:'picker-search'},q,g),list,submit);
  const normalize=name=>name.toLocaleLowerCase().replaceAll('ё','е');
  const matches=(name,query)=>[name,tr(name)].some(v=>normalize(v).includes(query));
  function option(name,exercise,create=false){
   const already=used.includes(name);
   const mark=h('span',{class:'picker-check'});
   const button=h('button',{class:'pi',disabled:already,onclick:()=>{
    if(create){
     custom.add(name);
     q.value='';
     g.value='Все';
    }
    if(selected.has(name))selected.delete(name);
    else selected.add(name);
    submit.disabled=!selected.size;
    submit.textContent=tr('Добавить')+(selected.size?' ('+selected.size+')':'');
    sync();
    if(create)fill();
   }},exercise&&thumb(name,true),
    h('span',{class:'grow'},h('b',{},create?tr('Создать')+' «'+name+'»':name),
     exercise&&h('small',{},tr(exercise.g)+' · '+tr(exercise.e))),mark);
   function sync(){
    const active=already||selected.has(name);
    button.setAttribute('aria-pressed',String(active));
    mark.replaceChildren(icon(active?'check':'plus',17));
   }
   sync();
   return button;
  }
  function fill(){
   const input=q.value.trim(),query=normalize(input);
   const results=EX.filter(x=>(g.value==='Все'||x.g===g.value)&&matches(x.n,query));
   const names=g.value==='Все'?[...custom].filter(name=>matches(name,query)):[];
   const exact=name=>[name,tr(name)].some(v=>normalize(v)===query);
   const create=input&&![...custom,...used,...EX.map(x=>x.n)].some(exact);
   list.replaceChildren(...names.map(name=>option(name)),...results.map(x=>option(x.n,x)));
   if(create)list.append(option(input,null,true));
   if(!list.children.length)list.append(h('p',{class:'mut'},'Ничего не найдено'));
   list.scrollTop=0;
  }
  q.oninput=fill;
  g.onchange=fill;
  q.onkeydown=event=>{
   if(event.key==='Enter'&&!event.isComposing){
    event.preventDefault();
    list.querySelector('button:not(:disabled)')?.click();
   }
  };
  const close=()=>modal.close();
  const signal=viewListeners.signal;
  signal.addEventListener('abort',close,{once:true});
  modal.onclose=()=>{signal.removeEventListener('abort',close);modal.remove()};
  fill();
  document.body.append(modal);
  modal.showModal();
 };
 return h('button',{class:'b picker-open',onclick:open},icon('plus'),'Добавить упражнение');
}
function orderedExercises(items,plan=false){
 const list=h(plan?'ol':'div',{class:plan?'plan-order':'session-order'},items.map(plan?planExercise:exerciseCard));
 if(items.length<2)return list;
 const status=h('span',{role:'status'},'Удерживай название до подсветки, затем перетащи.');
 const undo=h('button',{class:'order-undo',type:'button','aria-label':'Отменить перенос',hidden:true},'Отменить');
 reorderCards(list,items,{
  signal:viewListeners.signal,status,undo,
  onChange:()=>{if(!plan)persistSession()}
 });
 return h('div',{class:'exercise-order'},h('div',{class:'order-hint'},status,undo),list);
}
function dragHandle(name){
 return h('span',{class:'drag-handle',role:'spinbutton',tabindex:0,'aria-label':tr('Переместить')+' · '+tr(name),
  'aria-valuemin':1,'aria-keyshortcuts':'ArrowUp ArrowDown Home End'},
  h('span',{'aria-hidden':'true'}));
}
function setText(set){
 const label=set.warmup?tr('Разминка')+' · ':'';
 if(set.seconds!=null)return label+clockText(set.seconds)+(set.w?' + '+formatWeight(set.w):'');
 return label+(set.w?formatWeight(set.w)+' × ':'')+set.r+' '+tr('повт.');
}
function pairText(entry){
 return entry.partner ? tr('Суперсет')+' · '+tr(entry.partner) : '';
}
function planEntry(plan,ex){
 const partner=plan.pairs?.find(pair=>pair.includes(ex))?.find(name=>name!==ex);
 const sets=plan.prescriptions?.[ex];
 return {ex,sets:Array.isArray(sets)?sets:[],...(partner?{partner}:{})};
}
function toolsButton(item,plan=false){
 const name=plan?item:item.ex;
 return h('button',{type:'button',class:'open-tools',title:'Инструменты',
  'aria-label':tr('Инструменты')+' · '+tr(name),onclick:()=>{
   const entries=plan?draft.ex.map(ex=>planEntry(draft,ex)):sess.entries;
   const entry=plan?entries.find(e=>e.ex===name):item;
   openWorkoutTools({h,tr,units:S.settings.units,library:EX,thumb,entry,entries,plan,signal:viewListeners.signal,
    changed:old=>{
     if(plan){
      draft.ex=entries.map(e=>e.ex);
      draft.pairs=pairsFor(entries);
      if(old&&draft.prescriptions)delete draft.prescriptions[old];
     }else if(old){
      entry.sets=lastSets(entry.ex);
      delete entry.feeling;
      delete entry.note;
     }
     err='';
     render();
    }});
  }},'•••');
}
function recordText(record){
 const {metric,value}=record;
 return metric==='seconds'?clockText(value):metric==='weight'?formatWeight(value):value+' '+tr('повт.');
}
function announceRecord(name,text){
 const notice=h('div',{class:'record-notice','aria-hidden':'true'},h('strong',{},text),h('span',{},name));
 document.querySelector('.record-notice')?.remove();
 document.body.append(notice);
 const timer=setTimeout(()=>notice.remove(),3600);
 viewListeners.signal.addEventListener('abort',()=>{clearTimeout(timer);notice.remove()},{once:true});
}
function liveRecord(entry,node,confirmed=false){
 if(sess.editing)return ()=>{};
 const history=exerciseHistory(S.logs,entry.ex,sess.date,null,Infinity);
 const previous=scores(history.flatMap(item=>item.entry.sets));
 return ()=>{
  const completed=entry.sets.filter(set=>(confirmed||!sess.timer||set.done)&&Number.isFinite(Number(set.w||0))&&
    Number.isSafeInteger(Number(set.seconds??set.r))&&Number(set.seconds??set.r)>0&&
    (set.input===undefined||Number.isFinite(kilograms(set.input,set.units))));
  const improvements=records(completed,previous);
  const text=improvements.length?'🏆 '+tr(sess.timer||confirmed?'Личный рекорд':'Выше прошлого рекорда')+' · '+improvements.map(recordText).join(' · '):'';
  if(node.textContent!==text)node.textContent=text;
 };
}
function stopSetClock(set){
 if(set.clock?.since==null)return;
 const elapsed=elapsedMs(set.clock);
 set.clock={elapsed,since:null};
 set.seconds=Math.max(1,Math.floor(elapsed/1000));
}
function runningSet(){
 return sess?.entries.find(entry=>entry.sets.some(set=>set.clock?.since!=null))?.sets.find(set=>set.clock?.since!=null);
}
function stopwatch(set,number){
 const running=set.clock?.since!=null;
 const button=h('button',{type:'button',class:'set-watch'+(running?' active-watch':''),
  disabled:Boolean(set.done||sess.timer?.since===null),onclick:()=>{
   if(running)stopSetClock(set);
   else{
    const active=runningSet();
    if(active)stopSetClock(active);
    stopRest();
    set.clock={elapsed:set.clock?.elapsed||0,since:Date.now()};
   }
   render();
  }},running?'Пауза':set.clock?'Продолжить':'Секундомер');
 const elapsed=set.clock?Math.floor(elapsedMs(set.clock)/1000):0;
 const row=h('div',{class:'watch-row'},
  h('strong',{role:'timer',class:running?'watch-value running':'watch-value'},clockText(elapsed)),button);
 if(set.clock&&!running&&!set.done)row.append(h('button',{class:'reset-watch',type:'button',
  'aria-label':tr('Сбросить')+' · '+number,onclick:()=>{delete set.clock;set.seconds='';render()}},'↺'));
 return row;
}
function planExercise(name){
 const entry=planEntry(draft,name);
 const summary=entry.sets.map(setText).join(' · ');
 return h('li',{class:'plan-step sort-card drag-area'},
  draft.ex.length>1&&dragHandle(name),thumb(name,1),
  h('div',{class:'grow'},h('strong',{class:'exercise-name'},name),entry.partner&&h('small',{class:'pair-label'},pairText(entry)),summary&&h('small',{},summary)),toolsButton(name,true),
  h('button',{class:'x','aria-label':tr('Убрать')+' '+tr(name),onclick:event=>{
   const item=event.currentTarget.closest('.plan-step');
   draft.ex.splice(Array.prototype.indexOf.call(item.parentNode.children,item),1);
   if(draft.pairs)draft.pairs=draft.pairs.filter(pair=>!pair.includes(name));
   if(draft.prescriptions&&!draft.ex.includes(name))delete draft.prescriptions[name];
   render();
  }},'×'));
}
function createPlanFromLog(log){
 if(draft&&!confirm(tr('Заменить черновик плана?')))return;
 draft=planFromLog(log);
 let suffix=2;
 while(S.workouts.some(plan=>plan.name===draft.name))draft.name=log.name+' ('+(suffix++)+')';
 go('plans');
}
function savePlan(){
 const name=draft.name.trim();
 if(!name||!draft.ex.length){
  err='Введите название и добавьте хотя бы одно упражнение.';
  return render();
 }
 const original=S.workouts;
 const index=draft.id?original.findIndex(plan=>plan.id===draft.id):-1;
 const plan={...original[index],id:index<0?uid():draft.id,name,ex:[...draft.ex]};
 if(draft.prescriptions&&Object.keys(draft.prescriptions).length)plan.prescriptions={...draft.prescriptions};
 else delete plan.prescriptions;
 if(draft.pairs?.length)plan.pairs=draft.pairs;
 else delete plan.pairs;
 S.workouts=[...original];
 if(index<0)S.workouts.push(plan);
 else S.workouts[index]=plan;
 const previousSettings=S.settings;
 if(index>=0&&S.settings.calendarPlans){
  S.settings={...previousSettings,calendarPlans:updateUpcoming(previousSettings.calendarPlans,S.logs,plan.id,name,today())};
 }
 if(!save()){
  S.settings=previousSettings;
  S.workouts=original;
  err='Не удалось сохранить план. Проверь свободное место на устройстве.';
  return render();
 }
 draft=null;
 err='';
 render();
}
function plans(){
 if(libraryOpen)return trainingLibraryV();
 if(draft){
  const nm=h('input',{id:'nm','aria-label':'Название тренировки',oninput:e=>draft.name=e.target.value,placeholder:'Название, например «Грудь и трицепс»',value:draft.name});
  return h('div',{},h('h2',{},draft.id?'Редактировать тренировку':'Новая тренировка'),
   h('div',{class:'card'},nm,
    orderedExercises(draft.ex,true),
    exPicker(draft.ex,names=>{draft.ex.push(...names);err='';render();document.querySelector('.picker-open').focus()}),
    draft.ex.length?null:h('p',{class:'mut'},'Добавьте упражнения в том порядке, в каком будете их делать.'),
    err&&h('p',{class:'err'},err),
    h('div',{class:'row'},h('button',{class:'b p',onclick:savePlan},'Сохранить тренировку'),h('button',{class:'b',onclick:()=>{draft=null;err='';render()}},'Отмена'))));
 }
 return planViews().home();
}
function sessionKey(){
 return KEY+'-session-'+(localOwner||'local');
}
function restoreSession(){
 try{
  const saved=JSON.parse(localStorage.getItem(sessionKey()));
  return validSession(saved)?saved:null;
 }catch{return null}
}
function persistSession(){
 if(!sess)return;
 try{
  localStorage.setItem(sessionKey(),JSON.stringify(sess));
 }catch{
  const status=document.getElementById('draft-status');
  if(status)status.textContent='Не удалось сохранить черновик. Проверь свободное место.';
 }
}
function clearSession(){
 sess=null;
 try{localStorage.removeItem(sessionKey())}catch{}
}
function openSession(next){
 if(sess&&!confirm('Заменить незавершённую запись тренировки?'))return;
 sess=next;
 go('log');
}
function startSess(w,date=today()){
 const entries=w.ex.map(ex=>{
  const prescribed=w.prescriptions?.[ex];
  const sets=Array.isArray(prescribed)&&prescribed.length
   ?prescribed.map(set=>({...copySet(set),w:Number(set.w)||''}))
   :lastSets(ex,date);
  return {...planEntry(w,ex),sets};
 });
 openSession({wid:w.id,name:w.name,date,entries});
}
function repeatSession(log){
 openSession({
  wid:log.wid,name:log.name,date:today(),
  entries:log.entries.map(entry=>({ex:entry.ex,...(entry.partner?{partner:entry.partner}:{}),sets:entry.sets.map(copySet)}))
 });
}
function editSession(log){
 openSession({...structuredClone(log),editing:true,original:JSON.stringify(log)});
}
function saveResult(){
 try{
  if(runningSet())throw new Error(tr('Останови секундомер перед сохранением.'));
  if(sess.date>today())throw new Error('Для будущей даты запланируй тренировку в календаре.');
  const entries=sessionEntries(sess.entries,Boolean(sess.timer));
  const name=sess.name.trim()||'Свободная тренировка';
  const log={id:sess.id||uid(),wid:sess.wid,date:sess.date,name,entries,note:sess.note?.trim()||''};
  if(sess.timer){
   log.durationSeconds=Math.floor(elapsedMs(sess.timer)/1000);
  }else if(sess.durationSeconds!=null){
   log.durationSeconds=sess.durationSeconds;
  }
  if(sess.restUntil||sess.restLeft)stopRest();
  showWorkoutFeedbackDialog(log);
 }catch(error){
  err=error.message;
  render();
  document.querySelector('#v .err')?.scrollIntoView({block:'center'});
 }
}

function workoutDatePicker(){
 let selected=sess.date||today();let month=new Date(selected+'T12:00');month.setDate(1);
 const wrap=h('div',{class:'workout-date-picker'});
 const panel=h('div',{class:'workout-calendar',role:'dialog','aria-label':'Выбор даты',hidden:true});
 const trigger=h('button',{type:'button',class:'workout-date-trigger','aria-haspopup':'dialog','aria-expanded':'false'});
 const locale=()=>({ru:'ru-RU',en:'en-US',de:'de-DE',zh:'zh-CN',ja:'ja-JP',fr:'fr-FR',hi:'hi-IN',es:'es-ES'})[S.settings.language]||'ru-RU';
 const update=()=>trigger.replaceChildren(h('span',{class:'date-icon'},icon('calendar')),h('span',{},new Date(selected+'T12:00').toLocaleDateString(locale(),{day:'numeric',month:'long',year:'numeric'})),h('span',{class:'date-chevron'},'⌄'));
 const draw=()=>{
  const y=month.getFullYear(),m=month.getMonth(),first=(new Date(y,m,1).getDay()+6)%7,days=new Date(y,m+1,0).getDate();
  const head=h('div',{class:'workout-calendar-head'},h('button',{type:'button',class:'calendar-nav','aria-label':'Предыдущий месяц',onclick:()=>{month.setMonth(month.getMonth()-1);draw()}},'‹'),h('strong',{},month.toLocaleDateString(locale(),{month:'long',year:'numeric'})),h('button',{type:'button',class:'calendar-nav','aria-label':'Следующий месяц',onclick:()=>{month.setMonth(month.getMonth()+1);draw()}},'›'));
  const week=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>h('span',{class:'calendar-weekday'},x)),cells=[];
  for(let i=0;i<first;i++)cells.push(h('span',{class:'calendar-empty'}));
  for(let d=1;d<=days;d++){const value=y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');cells.push(h('button',{type:'button',class:'calendar-day'+(value===selected?' selected':'')+(value===today()?' today':''),'aria-pressed':String(value===selected),onclick:()=>{sess.date=value;render()}},String(d)))}
  const manual=h('div',{class:'calendar-manual'},
   h('label',{},'Или введите дату вручную',h('input',{type:'text',inputmode:'numeric',placeholder:'ДД.ММ.ГГГГ',maxlength:10,value:selected.split('-').reverse().join('.'),class:'calendar-manual-input'})),
   h('button',{type:'button',class:'calendar-manual-apply',onclick:()=>{const raw=manual.querySelector('input').value.trim();const m=raw.match(/^(\d{1,2})[.\\/-](\d{1,2})[.\\/-](\d{4})$/);if(!m){manual.querySelector('input').setCustomValidity('Введите дату в формате ДД.ММ.ГГГГ');manual.querySelector('input').reportValidity();return}const d=new Date(+m[3],+m[2]-1,+m[1]);if(d.getFullYear()!==+m[3]||d.getMonth()!==+m[2]-1||d.getDate()!==+m[1]){manual.querySelector('input').setCustomValidity('Такой даты не существует');manual.querySelector('input').reportValidity();return}selected=m[3]+'-'+String(+m[2]).padStart(2,'0')+'-'+String(+m[1]).padStart(2,'0');sess.date=selected;render()}},'Применить'));
  panel.replaceChildren(head,h('div',{class:'workout-calendar-grid'},...week,...cells),h('button',{type:'button',class:'calendar-today',onclick:()=>{selected=today();sess.date=selected;render()}},'Сегодня'),manual);
 };
 trigger.addEventListener('click',()=>{panel.hidden=!panel.hidden;trigger.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)draw()});
 update();draw();wrap.append(trigger,panel);return wrap;
}
function sessionSummary(){
 const panel=h('section',{class:'session-summary','aria-label':'Сводка тренировки'});
 const timed=Boolean(sess.timer);
 const paused=timed&&sess.timer.since===null;
 const controls=h('div',{class:'session-controls'});
 if(timed){
  controls.append(h('strong',{id:'session-time',role:'timer'},clockText(Math.floor(elapsedMs(sess.timer)/1000))),
   h('button',{class:'b pause-session',onclick:toggleSessionClock},paused?'Продолжить':'Пауза'));
 }else if(!sess.editing){
  controls.append(h('button',{class:'b p',onclick:()=>{
   sess.timer={since:Date.now(),elapsed:0};
   err='';
   render();
  }},'Начать с таймером'));
 }
 if(paused){
  controls.append(h('button',{class:'b',onclick:()=>{
   if(!confirm(tr('Сбросить время и отметки? В обычной записи сохраняются все заполненные подходы.')))return;
   delete sess.timer;
   delete sess.restLeft;
   for(const entry of sess.entries)for(const set of entry.sets)delete set.done;
   err='';
   render();
  }},'Без таймера'));
 }else if(S.settings.rest>0){
  controls.append(h('button',{class:'b',onclick:()=>startRest(S.settings.rest)},
   tr('Отдых')+' '+clockText(Number(S.settings.rest))));
 }
 if(controls.childElementCount)panel.append(controls);
 if(timed){
  panel.append(h('progress',{class:'session-progress','aria-label':'Выполнено подходов'}),
   h('p',{class:'session-hint'},paused?'Тренировка на паузе':'Отмечай подходы галочкой. В историю попадут только отмеченные.'));
 }
 const stats=h('div',{class:'session-stats'},
  ...['Подходы','Повторы','Объём'].map(label=>h('div',{},h('span',{},label),h('strong'))));
 panel.append(stats,h('div',{class:'extra-totals'}));
 updateSummary(panel);
 return panel;
}
function updateSummary(panel){
 const timed=Boolean(sess.timer);
 const totals=workoutStats(sess.entries,timed);
 const [sets,reps,volume]=panel.querySelectorAll('.session-stats strong');
 sets.textContent=timed?totals.sets+' / '+totals.total:totals.sets;
 reps.textContent=totals.reps;
 volume.textContent=formatWeight(totals.volume);
 panel.querySelector('.extra-totals').textContent=[
  totals.seconds?tr('На время')+' · '+clockText(totals.seconds):'',
  totals.warmups?tr('Разминка')+' · '+totals.warmups:''
 ].filter(Boolean).join('   /   ');
 if(timed){
  const progress=panel.querySelector('progress');
  progress.max=totals.total||1;
  progress.value=totals.sets;
 }
}
function toggleSessionClock(){
 const now=Date.now();
 const timer=sess.timer;
 if(timer.since===null){
  timer.since=now;
  if(sess.restLeft>0)sess.restUntil=now+sess.restLeft;
  delete sess.restLeft;
 }else{
  const active=runningSet();
  if(active)stopSetClock(active);
  timer.elapsed=elapsedMs(timer,now);
  timer.since=null;
  if(sess.restUntil>now)sess.restLeft=sess.restUntil-now;
  delete sess.restUntil;
 }
 render();
}
function exerciseIcon(type){
 const icon=h('span',{class:'exercise-icon','aria-hidden':'true'});
 const paths={
  note:'M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4',
  clock:'M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2',
  fold:'M6 9l6 6 6-6',
  trash:'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7'
 };
 icon.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[type]+'"/></svg>';
 return icon;
}
function exerciseMemo(text){
 const node=h('p',{class:'exercise-memo'});
 node.textContent=text;
 return node;
}
function previousWorkouts(entry){
 const history=exerciseHistory(S.logs,entry.ex,sess.date,sess);
 if(!history.length)return null;
 const last=history[0];
 const formatSets=sets=>sets.map(setText).join(' · ');
 const details=h('details',{class:'exercise-history'});
 const summary=h('summary',{},
  h('span',{class:'prior-caption'},tr('Прошлый результат')+' · '+fd(last.date),
   h('span',{},'История',exerciseIcon('fold'))),
  h('strong',{},formatSets(last.entry.sets)));
 if(last.entry.note)summary.append(exerciseMemo(last.entry.note));
 details.append(summary);
 // Build the full list only when the athlete asks for it.
 details.addEventListener('toggle',()=>{
  if(!details.open||details.childElementCount>1)return;
  const panel=h('div',{class:'recent-sessions'});
  for(const {date,name,entry:past} of history){
   const when=new Date(date+'T12:00').toLocaleDateString(S.settings.language,{day:'numeric',month:'short',year:'numeric'});
   panel.append(h('div',{class:'recent-session'},
    h('div',{},h('time',{datetime:date},when),h('span',{},name)),
    h('strong',{},formatSets(past.sets)),
    past.feeling&&h('small',{},({easy:'Легко',normal:'Нормально',hard:'Тяжело'})[past.feeling]),
    past.note&&exerciseMemo(past.note)));
  }
  details.append(panel);
 });
 return h('div',{},details,last.entry.feeling&&h('p',{class:'workout-progression-hint'},progressionHint(last.entry.feeling)));
}
function exerciseTools(entry){
 const name=entry.ex;
 const group=h('div',{class:'exercise-tools'});
 const tools=h('div',{class:'exercise-actions'});
 const notePanel=h('div',{class:'entry-note',hidden:true});
 const noteButton=h('button',{class:'entry-note-button',type:'button','aria-expanded':'false',
  'aria-label':tr('Заметка')+' · '+tr(name),onclick:()=>showNote(notePanel.hidden,true)},
  exerciseIcon('note'),'Заметка');
 function showNote(open,focus){
  if(open&&!notePanel.firstChild){
   const field=h('textarea',{rows:2,maxlength:600,'aria-label':tr('Заметка к упражнению')+' · '+tr(name),
    placeholder:'Техника, настройки тренажёра, ощущения',oninput:()=>{
     entry.note=field.value;
     noteButton.classList.toggle('has-note',Boolean(entry.note.trim()));
    }});
   field.value=entry.note||'';
   notePanel.append(field);
  }
  noteButton.setAttribute('aria-expanded',String(open));
  notePanel.hidden=!open;
  if(open&&focus)notePanel.firstChild.focus();
 }
 if(entry.note){
  noteButton.classList.add('has-note');
  showNote(true,false);
 }
 tools.append(noteButton);
 group.append(tools,notePanel);
 if(sess.editing){tools.append(toolsButton(entry));return group;}

 const restPanel=h('div',{class:'rest-options',hidden:true});
 const label=seconds=>seconds?clockText(seconds):tr('Выкл.');
 const restButton=h('button',{class:'entry-rest-button',type:'button','aria-expanded':'false',onclick:()=>{
  restPanel.hidden=!restPanel.hidden;
  restButton.setAttribute('aria-expanded',String(!restPanel.hidden));
  if(!restPanel.hidden)drawOptions();
 }});
 function updateRestLabel(){
  const seconds=exerciseRest(S.settings,name);
  const text=tr('Отдых')+' '+label(seconds);
  restButton.replaceChildren(exerciseIcon('clock'),text);
  restButton.setAttribute('aria-label',text+' · '+tr(name));
  restButton.classList.toggle('custom-rest',Object.hasOwn(S.settings.exerciseRest||{},name));
 }
 function choose(value){
  const previous=S.settings.exerciseRest;
  const next={...previous,[name]:value};
  if(value==null)delete next[name];
  S.settings.exerciseRest=next;
  if(!save()){
   S.settings.exerciseRest=previous;
   return;
  }
  updateRestLabel();
  restPanel.hidden=true;
  restButton.setAttribute('aria-expanded','false');
  restButton.focus({preventScroll:true});
 }
 function drawOptions(){
  const values=S.settings.exerciseRest||{};
  const current=Object.hasOwn(values,name)?values[name]:null;
  const choices=h('div',{class:'rest-choices'});
  for(const value of [null,...restOptions]){
   choices.append(h('button',{type:'button','aria-pressed':String(current===value),onclick:()=>choose(value)},
    value==null?tr('По умолчанию')+' · '+label(Number(S.settings.rest)):label(value)));
  }
  restPanel.replaceChildren(h('p',{},'Автоотдых для этого упражнения во всех тренировках'),choices);
 }
 updateRestLabel();
 tools.append(restButton,toolsButton(entry));
 group.append(restPanel);
 return group;
}
function exerciseCard(entry){
 const timed=Boolean(sess.timer);
 const body=h('div',{class:'exercise-body'});
 const count=h('small',{class:'exercise-count'});
 const fold=h('button',{class:'exercise-fold',type:'button',onclick:()=>{
  entry.collapsed=!entry.collapsed;
  updateHeader();
  persistSession();
 }},exerciseIcon('fold'));
 function updateHeader(){
  const total=entry.sets.length;
  const done=entry.sets.filter(set=>set.done).length;
  const complete=timed&&total>0&&done===total;
  const closed=Boolean(entry.collapsed);
  body.hidden=closed;
  count.hidden=!closed&&!timed;
  count.classList.toggle('complete',complete);
  count.textContent=(complete?'✓ '+tr('Готово'):tr('Подходы'))+' · '+(timed?done+' / ':'')+total;
  fold.setAttribute('aria-expanded',String(!closed));
  fold.setAttribute('aria-label',tr(closed?'Развернуть':'Свернуть')+' · '+tr(entry.ex));
 }
 updateHeader();
 const duration=entry.sets.some(set=>set.seconds!=null);
 const rows=h('div',{class:'set-list'});
 const header=()=>h('div',{class:'set-line set-head'},h('span',{},'№'),
  h('span',{},tr('Вес')+', '+weightUnit()),h('span',{},duration?'Секунды':'Повторы'),
  timed&&h('span',{},'Готово'));
 const multiple=sess.entries.length>1;
 const card=h('article',{class:'card workout-exercise-card sort-card'},
  h('div',{class:'exercise-header'+(multiple?' drag-area':'')},multiple&&dragHandle(entry.ex),
   thumb(entry.ex,1),h('div',{class:'grow'},h('h3',{class:'exercise-name'},entry.ex),count),fold),body);
 const paired=partnerOf(sess.entries,entry);
 if(paired){
  const link=h('button',{type:'button',class:'pair-label',onclick:()=>{
   const next=document.querySelectorAll('.session-order .workout-exercise-card')[sess.entries.indexOf(paired)];
   if(paired.collapsed)next.querySelector('.exercise-fold').click();
   next.scrollIntoView({block:'start'});
  }},pairText(entry));
  card.insertBefore(link,body);
 }
 const badge=h('div',{class:'live-record',role:'status'});
 const updateRecord=liveRecord(entry,badge);
 body.append(h('div',{class:'exercise-context'},previousWorkouts(entry),exerciseTools(entry)),rows,badge);
 body.addEventListener('input',updateRecord);
 updateRecord();
 const removeExercise=h('button',{class:'remove-exercise',type:'button','aria-label':tr('Убрать')+' '+tr(entry.ex),onclick:()=>{
  if((entry.note?.trim()||entry.sets.some(set=>set.done||set.r||set.w||set.seconds||set.clock))&&!confirm(tr('Удалить упражнение и его данные?')))return;
  changePair(sess.entries,entry,null);
  sess.entries=sess.entries.filter(item=>item!==entry);
  render();
 }},exerciseIcon('trash'));
 const hasWarmup=entry.sets.some(set=>set.warmup);
 let warmNumber=0,workNumber=0;
 entry.sets.forEach((set,index)=>{
  if(!index||Boolean(entry.sets[index-1].warmup)!==Boolean(set.warmup)){
   if(hasWarmup)rows.append(h('strong',{class:'set-group-label'},set.warmup?'Разминка':'Рабочие подходы'));
   rows.append(header());
  }
  const number=set.warmup?++warmNumber:++workNumber;
  const rowLabel=set.warmup?tr('Разминка')+' '+number:number;
  const weight=h('input',{type:'text',inputmode:'decimal',value:setWeight(set,S.settings.units),
   'aria-label':tr('Вес, подход')+' '+rowLabel,oninput:event=>{
    set.input=event.target.value;
    set.units=S.settings.units;
    set.w=unitToKg(set.input);
   }});
  const fieldName=duration?'seconds':'r';
  const reps=h('input',{type:'text',inputmode:'numeric',value:set[fieldName]??'',readonly:set.clock?.since!=null,
   'aria-label':tr(duration?'Секунды, подход':'Повторы, подход')+' '+rowLabel,oninput:event=>{
    set[fieldName]=event.target.value;
    if(duration&&set.clock){
     delete set.clock;
     const replacement=stopwatch(set,number);
     watchRow.replaceWith(replacement);
     watchRow=replacement;
    }
   }});
  const remove=h('button',{class:'x remove-set','aria-label':tr('Удалить подход')+' '+rowLabel,onclick:()=>{
   if(set.clock?.since!=null&&!confirm(tr('Остановить секундомер и удалить подход?')))return;
   entry.sets.splice(index,1);
   if(!entry.sets.length&&duration)entry.sets.push({w:'',seconds:''});
   render();
  }},'×');
  let watchRow=duration?stopwatch(set,number):null;
  const line=h('div',{class:'set-line'+(set.warmup?' warm-set':'')},
   h('span',{},number),weight,reps);
  if(timed){
   const check=h('button',{class:'check-set',type:'button',
    'aria-label':tr('Выполнено')+' · '+tr(entry.ex)+' · '+rowLabel,
    disabled:sess.timer.since===null,onclick:()=>{
     const wasRunning=set.clock?.since!=null;
     if(!set.done){
      const invalidWeight=!Number.isFinite(unitToKg(weight.value));
      const field=invalidWeight?weight:reps;
      if(invalidWeight||(!wasRunning&&(!Number.isSafeInteger(Number(reps.value))||Number(reps.value)<=0))){
       field.setCustomValidity(tr(invalidWeight?'Проверь вес':duration?'Укажи целое число секунд':'Укажи целое число повторов'));
       field.reportValidity();
       return;
      }
     }
     if(wasRunning){stopSetClock(set);reps.value=set.seconds}
     set.done=!set.done;
     if(duration){
      const replacement=stopwatch(set,number);
      watchRow.replaceWith(replacement);
      watchRow=replacement;
      refreshClocks();
     }
     const previousBadge=badge.textContent;
     updateRecord();
     if(set.done&&badge.textContent&&badge.textContent!==previousBadge)announceRecord(entry.ex,badge.textContent);
     if(!set.done)document.querySelector('.record-notice')?.remove();
     refresh();
     updateHeader();
     clearSessionError();
     updateSummary(document.querySelector('.session-summary'));
     const rest=exerciseRest(S.settings,entry.ex);
     const next=pendingPartner(sess.entries,entry,set);
     if(paired){
      const labels=document.querySelectorAll('.session-order .workout-exercise-card');
      for(const item of [paired,entry]){
       const label=labels[sess.entries.indexOf(item)]?.querySelector('.pair-label');
       if(label)label.textContent=pairText(item);
      }
     }
     if(next){
      stopRest();
      const button=card.querySelector('.pair-label');
      if(button)button.textContent=tr('Далее')+' · '+tr(next.ex);
     }
     else if(set.done&&rest>0){
      startRest(rest);
      const bar=restBar.getBoundingClientRect();
      const marked=check.getBoundingClientRect();
      if(marked.right>bar.left&&marked.left<bar.right&&marked.bottom>bar.top-10){
       window.scrollBy(0,marked.bottom-bar.top+10);
      }
     }
     else stopRest();
    }},'✓');
   function refresh(){
    line.classList.toggle('is-done',Boolean(set.done));
    check.setAttribute('aria-pressed',String(Boolean(set.done)));
    weight.readOnly=remove.disabled=Boolean(set.done);
    reps.readOnly=Boolean(set.done)||set.clock?.since!=null;
   }
   line.addEventListener('input',event=>event.target.setCustomValidity(''));
   refresh();
   line.append(check);
  }
  line.append(remove);
  rows.append(line);
  if(watchRow)rows.append(watchRow);
 });
 body.append(h('div',{class:'set-actions'},h('button',{class:'b workout-add-set','aria-label':'Добавить подход',onclick:()=>{
  const last=entry.sets.filter(set=>!set.warmup).at(-1);
  if(last){
   const {clock,...copy}=last;
   entry.sets.push({...copy,done:false});
  }else entry.sets.push(duration?{w:'',seconds:''}:{w:'',r:''});
  render();
  const rest=exerciseRest(S.settings,entry.ex);
  if(!timed&&!sess.editing&&!paired&&rest>0)startRest(rest);
 }},'Добавить подход'),removeExercise));
 return card;
}

function clearSessionError(){
 if(!err)return;
 err='';
 document.querySelector('.session-editor .err')?.remove();
}
function log(){
 if(!sess)return logStart();
 const summary=sessionSummary();
 return h('div',{class:'session-editor'+(sess.timer?' timed':''),oninput:()=>{
  clearSessionError();
  persistSession();
  updateSummary(summary);
 }},
  h('div',{class:'section-title'},h('h2',{},sess.editing?'Изменить запись':'Тренировка'),
   h('small',{id:'draft-status',class:'mut',role:'status'},'Черновик на устройстве')),
  h('input',{'aria-label':'Название тренировки',value:sess.name,maxlength:100,oninput:e=>sess.name=e.target.value}),
  workoutDatePicker(),
  summary,
  orderedExercises(sess.entries),
  exPicker(sess.entries.map(e=>e.ex),names=>{
   const index=sess.entries.length;
   for(const ex of names)sess.entries.push({ex,sets:lastSets(ex)});
   err='';
   render();
   document.querySelectorAll('.session-order>.card')[index]?.scrollIntoView({block:'start'});
  }),
  h('label',{class:'fl'},'Заметка к тренировке',h('textarea',{rows:2,maxlength:1500,placeholder:'Самочувствие, техника, цели на следующий раз',oninput:e=>sess.note=e.target.value},sess.note||'')),
  err&&h('p',{class:'err',role:'alert'},err),
  h('div',{class:'row',style:'margin-top:16px'},
   h('button',{class:'b p',onclick:saveResult},'Сохранить результат'),
   h('button',{class:'b',onclick:()=>{
    if((sess.entries.length||sess.note)&&!confirm('Сбросить незавершённую запись?'))return;
    clearSession();err='';render();
   }},'Отмена')));
}

function chart(pts,unit){
 if(!pts.length)return h('p',{class:'mut'},'Добавьте запись, чтобы увидеть график.');
 const W=360,H=220,left=42,right=14,top=18,bottom=38,plotW=W-left-right,plotH=H-top-bottom;
 const values=pts.map(x=>Number(x.v)).filter(Number.isFinite);
 if(!values.length)return h('p',{class:'mut'},'Недостаточно данных для графика.');
 const mn=Math.min(...values),mx=Math.max(...values),pad=(mx-mn)||Math.max(mx*.08,1),lo=Math.max(0,mn-pad*.18),hi=mx+pad*.18;
 const X=i=>pts.length===1?left+plotW/2:left+i*plotW/(pts.length-1),Y=v=>top+(hi-v)/(hi-lo)*plotH;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),fillId='chart-fill-'+uid(),lineId='chart-line-'+uid();
 const el=(tag,attrs,parent=svg)=>{const n=document.createElementNS(ns,tag);Object.entries(attrs||{}).forEach(([k,v])=>n.setAttribute(k,String(v)));parent.appendChild(n);return n};
 svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('class','chart');svg.setAttribute('role','img');svg.setAttribute('aria-label','График: '+unit);
 const defs=el('defs',{});
 const grad=el('linearGradient',{id:fillId,x1:'0',x2:'0',y1:'0',y2:'1'},defs);
 el('stop',{offset:'0%','stop-color':'var(--cy)','stop-opacity':'.28'},grad);el('stop',{offset:'100%','stop-color':'var(--cy)','stop-opacity':'0'},grad);
 const lineGrad=el('linearGradient',{id:lineId,x1:'0',x2:'1',y1:'0',y2:'0'},defs);
 el('stop',{offset:'0%','stop-color':'var(--acc)'},lineGrad);el('stop',{offset:'100%','stop-color':'var(--cy)'},lineGrad);
 for(let i=0;i<4;i++){const y=top+i*plotH/3,val=hi-i*(hi-lo)/3;el('line',{x1:left,x2:W-right,y1:y,y2:y,class:'chart-gridline'});const t=el('text',{x:left-9,y:y+4,'text-anchor':'end',class:'chart-axis-label'});t.textContent=(Math.abs(val)>=100?Math.round(val):Number(val.toFixed(1)))}
 const coords=pts.map((q,i)=>[X(i),Y(Number(q.v))]).filter(x=>Number.isFinite(x[1]));
 if(!coords.length)return h('p',{class:'mut'},'Недостаточно данных для графика.');
 const line=coords.map(x=>x.join(',')).join(' '),base=top+plotH;
 const area='M '+coords[0][0]+' '+base+' L '+coords.map(x=>x.join(' ')).join(' L ')+' L '+coords[coords.length-1][0]+' '+base+' Z';
 el('path',{d:area,fill:'url(#'+fillId+')'});
 if(coords.length>1)el('polyline',{points:line,fill:'none',stroke:'url(#'+lineId+')','stroke-width':3.5,'stroke-linecap':'round','stroke-linejoin':'round'});
 coords.forEach((xy,i)=>{el('circle',{cx:xy[0],cy:xy[1],r:7,fill:'var(--surf)',stroke:'var(--cy)','stroke-width':2.5});el('circle',{cx:xy[0],cy:xy[1],r:3.2,fill:'var(--acc)'});});
 const labelIndexes=[...new Set([0,Math.floor((pts.length-1)/2),pts.length-1])];
 labelIndexes.forEach(i=>{const t=el('text',{x:X(i),y:H-12,'text-anchor':i===0?'start':i===pts.length-1?'end':'middle',class:'chart-date-label'});t.textContent=pts[i].d});
 const latest=pts[pts.length-1],value=Number(latest.v),badge=el('g',{class:'chart-current-value'});
 const bx=Math.min(W-right-76,Math.max(left,X(pts.length-1)-36)),by=Math.max(2,Y(value)-31);
 el('rect',{x:bx,y:by,width:72,height:24,rx:12,fill:'var(--acc)'},badge);
 const textNode=el('text',{x:bx+36,y:by+16,'text-anchor':'middle',class:'chart-current-text'},badge);textNode.textContent=value.toLocaleString('ru-RU',{maximumFractionDigits:1});
 return svg;
}
const restBar=document.getElementById('rest');
let clockInterval;
function startRest(seconds){
 if(!sess||seconds<=0)return;
 const status=document.getElementById('rest-status');
 if(status)status.textContent='';
 sess.restUntil=Date.now()+seconds*1000;
 delete sess.restLeft;
 persistSession();
 refreshClocks();
}
function stopRest(){
 if(sess){
  delete sess.restUntil;
  delete sess.restLeft;
  persistSession();
 }
 refreshClocks();
}
function refreshClocks(){
 clearInterval(clockInterval);
 const clock=document.getElementById('session-time');
 const countdown=document.getElementById('rest-time');
 document.getElementById('rest-label').textContent=tr('Отдых');
 const running=clock&&sess?.timer?.since!=null;
 const setClock=document.querySelector('.watch-value.running');
 const watch=setClock&&runningSet()?.clock;
 function display(element,seconds){
  const value=clockText(seconds);
  if(element.textContent!==value)element.textContent=value;
 }
 function tick(){
  const now=Date.now();
  if(watch)display(setClock,Math.floor(elapsedMs(watch,now)/1000));
  if(running)display(clock,Math.floor(elapsedMs(sess.timer,now)/1000));
  const remaining=sess?.restUntil?Math.ceil((sess.restUntil-now)/1000):0;
  if(restBar.hidden!==(remaining<=0))restBar.hidden=remaining<=0;
  if(remaining>0){
   display(countdown,remaining);
  }else if(sess?.restUntil){
   const delay=now-sess.restUntil;
   delete sess.restUntil;
   persistSession();
   if(delay<5000){
    try{navigator.vibrate?.([200,100,200])}catch{}
    if(S.settings.notifications)notifyRestFinished();
    const status=document.getElementById('rest-status');
    if(status){
     status.textContent=tr('Отдых закончен');
     setTimeout(()=>{status.textContent=''},3000);
    }
   }
  }
  if(!running&&!watch&&restBar.hidden)clearInterval(clockInterval);
 }
 tick();
 if(running||watch||!restBar.hidden)clockInterval=setInterval(tick,500);
}
document.getElementById('rs').addEventListener('click',stopRest);
function adjustRest(seconds){
 if(!sess?.restUntil)return;
 sess.restUntil+=seconds*1000;
 if(sess.restUntil<=Date.now())return stopRest();
 persistSession();
 refreshClocks();
}
document.getElementById('rplus').addEventListener('click',()=>adjustRest(15));
document.getElementById('rminus')?.addEventListener('click',()=>adjustRest(-15));
async function notifyRestFinished(){
 if(!('Notification' in window)||Notification.permission!=='granted')return;
 const options={body:'Время отдыха закончилось. Следующий подход!'};
 try{
  const registration=await navigator.serviceWorker?.getRegistration();
  if(registration)await registration.showNotification('Журнал тренировок',options);
  else new Notification('Журнал тренировок',options);
 }catch{
  // The timer remains visible when system notifications are unavailable.
 }
}
function body(){
 const bi=h('input',{type:'text',inputmode:'decimal',placeholder:tr('Вес тела, '+(S.settings.units==='lb'?'lb':'кг')),'aria-label':tr('Вес тела, '+(S.settings.units==='lb'?'lb':'кг'))});
 const last=S.body[S.body.length-1];
 return h('div',{},h('h2',{},'Вес тела'),h('div',{class:'card'},
  h('div',{class:'row'},h('div',{class:'grow'},bi),h('button',{class:'b',onclick:()=>{const w=unitToKg(bi.value);if(!w){bi.setCustomValidity('Введи вес больше нуля');bi.reportValidity();return}bi.setCustomValidity('');const d=today();S.body=S.body.filter(b=>b.date!==d);S.body.push({date:d,w});S.body.sort((a,b)=>a.date.localeCompare(b.date));save();render()}},'Записать')),
  last?h('p',{class:'mut'},'Последняя запись: '+(S.settings.units==='lb'?(last.w*2.2046226218).toFixed(1):last.w)+' '+(S.settings.units==='lb'?'lb':'кг')+', '+fd(last.date)):h('p',{class:'mut'},'Записывайте вес раз в несколько дней, и здесь появится график.'),
  S.body.length>1?chart(S.body.map(b=>({d:fd(b.date),v:displayWeight(b.w)})),'вес тела'):null));
}
function downloadBackup(journal,suffix=''){
 const url=URL.createObjectURL(new Blob([JSON.stringify(journal)],{type:'application/json'}));
 const link=h('a',{href:url,download:'training-journal-'+today()+suffix+'.json'});
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function backup(){
 const status=h('p',{class:'mut',role:'status'});
 const file=h('input',{type:'file',accept:'.json,application/json',hidden:true});
 let selection=0;
 file.addEventListener('change',async()=>{
  const selected=file.files[0];
  if(!selected)return;
  file.value='';
  const owner=localOwner;
  const request=++selection;
  status.textContent='';
  let next;
  try{
   next=readBackup(await selected.text());
  }catch{
   if(request===selection)status.textContent=tr('Не удалось открыть файл. Выбери JSON-копию журнала.');
   return;
  }
  if(request!==selection||owner!==localOwner||!file.isConnected)return;
  previewBackup(selected.name,next,file);
 });
 return h('section',{class:'card'},h('h3',{},'Резервная копия'),
  h('p',{class:'mut'},'Файл JSON содержит планы, результаты, профиль, замеры и настройки.'),
  h('div',{class:'row'},h('button',{class:'b',onclick:()=>downloadBackup(S)},'Скачать копию'),
   h('button',{class:'b',onclick:()=>file.click()},'Открыть копию'),file),status);

}
function previewBackup(filename,next,source){
 const current=S;
 const owner=localOwner;
 const version=revision;
 const error=h('p',{class:'mut',role:'status',hidden:true});
 const dialog=h('dialog',{class:'confirm-dialog backup-preview','aria-labelledby':'backup-preview-title','aria-describedby':'backup-preview-description'});
 function latestWorkout(journal){
  const latest=journal.logs.reduce((date,log)=>log.date>date?log.date:date,'');
  return latest?h('time',{datetime:latest},latest):'—';
 }
 const rows=[
  ['Тренировки',current.logs.length,next.logs.length],
  ['Планы',current.workouts.length,next.workouts.length],
  ['Замеры',current.body.length,next.body.length],
  ['Последняя тренировка',latestWorkout(current),latestWorkout(next)]
 ];
 const restore=h('button',{class:'b danger-button',type:'button',onclick:()=>{
  if(S!==current||revision!==version||localOwner!==owner||!source.isConnected){
   error.hidden=false;
   error.textContent=tr('Журнал изменился. Открой копию снова для сравнения.');
   restore.disabled=true;
   return;
  }
  S=next;
  if(!save()){
   S=current;
   error.hidden=false;
   error.textContent=tr('Недостаточно места для восстановления.');
   return;
  }
  clearSession();
  draft=null;
  sel=null;
  dialog.close();
  applyTheme();
  go('plans');
 }},'Восстановить');
 dialog.append(
  h('h2',{id:'backup-preview-title'},'Просмотр резервной копии'),
  h('p',{class:'mut'},document.createTextNode(filename)),
  h('table',{},
   h('thead',{},h('tr',{},h('td'),h('th',{scope:'col'},'В журнале'),h('th',{scope:'col'},'В копии'))),
   h('tbody',{},rows.map(([label,before,after])=>h('tr',{},h('th',{scope:'row'},label),h('td',{},before),h('td',{},after))))),
  h('p',{id:'backup-preview-description'},'Восстановление заменит планы, историю, профиль, замеры и настройки и сбросит черновик тренировки.'),
  owner&&h('p',{class:'mut'},'Для этого аккаунта изменения также синхронизируются с облаком.'),
  h('button',{class:'b',type:'button',onclick:()=>downloadBackup(S,'-before-restore')},'Скачать текущую копию'),
  h('div',{class:'confirm-actions'},h('button',{class:'b',type:'button',autofocus:true,onclick:()=>dialog.close()},'Отмена'),restore),
  error
 );
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);
 dialog.showModal();
}
let muscleRange='week',muscleDetail='';
let compareMuscles=['Грудь','Трицепс','Передняя дельта'];
function muscleAnalytics(){
 const groups=[...MUSCLE_GROUPS];
 const now=new Date();now.setHours(0,0,0,0);const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const endDate=iso(now),sd=new Date(now);if(muscleRange==='week')sd.setDate(sd.getDate()-6);else if(muscleRange==='month')sd.setDate(sd.getDate()-29);else if(muscleRange==='quarter')sd.setMonth(sd.getMonth()-3);
 const startDate=muscleRange==='all'?'0000-01-01':iso(sd),duration=Math.max(1,Math.round((now-sd)/86400000)+1),pe=new Date(sd);pe.setDate(pe.getDate()-1);const ps=new Date(pe);ps.setDate(ps.getDate()-duration+1);
 // Historical entries remain unchanged: muscle contributions are derived at read time.
 const collect=(from,to)=>{
  const out=Object.fromEntries(groups.map(g=>[g,{sets:0,directSets:0,indirectSets:0,volume:0,workouts:new Set(),exercises:new Map()}]));
  S.logs.filter(l=>l.date>=from&&l.date<=to).forEach(log=>(log.entries||[]).forEach(entry=>{
   const fallbackGroup=EXM[entry.ex]?.g||'';
   const contributions=getExerciseMuscleContributions(entry.ex,fallbackGroup);
   if(!contributions.length)return;
   const validSets=(entry.sets||[]).filter(set=>!set.warmup&&Number(set.seconds??set.r)>0);
   if(!validSets.length)return;
   contributions.forEach(({muscle,coefficient,type})=>{
    const group=out[muscle];if(!group)return;
    group.workouts.add(log.date);
    const ex=group.exercises.get(entry.ex)||{sets:0,directSets:0,indirectSets:0,volume:0,coefficient};
    validSets.forEach(set=>{
     const reps=Number(set.r)||0,weight=Number(set.w)||0,weighted=coefficient;
     group.sets+=weighted;ex.sets+=weighted;
     if(type==='direct'){group.directSets+=1;ex.directSets+=1}else{group.indirectSets+=weighted;ex.indirectSets+=weighted}
     if(weight>0){group.volume+=weight*reps*weighted;ex.volume+=weight*reps*weighted}
    });
    group.exercises.set(entry.ex,ex);
   });
  }));
  return out;
 };
 const cur=collect(startDate,endDate),prev=collect(muscleRange==='all'?'0000-01-01':iso(ps),iso(pe));
 const cards=groups.map(g=>({g,...cur[g],previous:prev[g]})).filter(x=>x.sets||x.previous.sets).sort((a,b)=>b.sets-a.sets),total=cards.reduce((n,x)=>n+x.sets,0),max=Math.max(1,...cards.map(x=>x.sets));
 const muscleMap=()=>{
  const values=Object.fromEntries(groups.map(g=>[g,cur[g].sets]));
  const parts={
   front:[
    ['Плечи','M47 57 C36 53 29 62 30 74 Q32 86 43 91 L53 78 L54 64 Z'],
    ['Плечи','M73 57 C84 53 91 62 90 74 Q88 86 77 91 L67 78 L66 64 Z'],
    ['Грудь','M48 77 Q54 69 60 76 Q66 69 72 77 L78 91 Q74 101 60 103 Q46 101 42 91 Z'],
    ['Бицепс','M31 83 Q24 81 22 94 L27 119 Q30 128 38 126 L43 111 L39 91 Z'],
    ['Бицепс','M89 83 Q96 81 98 94 L93 119 Q90 128 82 126 L77 111 L81 91 Z'],
    ['Пресс','M49 103 Q60 107 71 103 L73 145 Q60 152 47 145 Z'],
    ['Пресс','M51 111 Q60 114 69 111 L69 121 Q60 124 51 121 Z'],
    ['Пресс','M50 124 Q60 127 70 124 L70 135 Q60 138 50 135 Z'],
    ['Квадрицепсы','M43 151 Q50 148 58 151 L56 193 Q53 211 43 218 Q37 211 38 194 Z'],
    ['Квадрицепсы','M62 151 Q70 148 77 151 L82 194 Q83 211 77 218 Q67 211 64 193 Z'],
    ['Икры','M42 224 Q48 220 55 224 L54 270 Q52 282 45 284 Q39 280 39 268 Z'],
    ['Икры','M65 224 Q72 220 78 224 L81 268 Q81 280 75 284 Q68 282 66 270 Z']
   ],
   back:[
    ['Плечи','M47 57 Q34 51 29 66 Q28 81 43 91 L55 77 L54 63 Z'],
    ['Плечи','M73 57 Q86 51 91 66 Q92 81 77 91 L65 77 L66 63 Z'],
    ['Спина','M48 75 Q60 68 72 75 L78 111 Q73 126 60 132 Q47 126 42 111 Z'],
    ['Спина','M52 83 Q60 79 68 83 L66 119 L60 126 L54 119 Z'],
    ['Трицепс','M31 83 Q24 82 22 96 L27 120 Q31 130 38 126 L43 109 L39 91 Z'],
    ['Трицепс','M89 83 Q96 82 98 96 L93 120 Q89 130 82 126 L77 109 L81 91 Z'],
    ['Ягодицы','M43 137 Q51 130 60 137 Q69 130 77 137 L79 160 Q72 172 60 172 Q48 172 41 160 Z'],
    ['Бицепс бедра','M43 174 Q50 170 58 174 L56 214 Q52 225 44 228 Q38 220 39 207 Z'],
    ['Бицепс бедра','M62 174 Q70 170 77 174 L81 207 Q82 220 76 228 Q68 225 64 214 Z'],
    ['Икры','M42 230 Q48 226 55 230 L54 270 Q52 282 45 284 Q39 280 39 268 Z'],
    ['Икры','M65 230 Q72 226 78 230 L81 268 Q81 280 75 284 Q68 282 66 270 Z']
   ]
  };
  const wrap=h('div',{class:'anatomy-map anatomy-map-3d'},h('div',{class:'anatomy-map-heading'},h('div',{},h('b',{},'Анатомическая карта'),h('p',{class:'mut'},'Объёмная модель мышц · нажми на область, чтобы посмотреть нагрузку')),h('span',{class:'anatomy-scale'},'Низкая → высокая нагрузка')));
  const figures=h('div',{class:'anatomy-real-image-wrap'});
  const viewer=h('div',{class:'muscle-3d-viewer','aria-label':'Интерактивная трёхмерная модель мышц человека'});
  const viewerControls=h('div',{class:'muscle-3d-controls'},h('button',{type:'button',class:'b muscle-3d-zoom',onclick:()=>window.dispatchEvent(new CustomEvent('muscle3d:zoom',{detail:{delta:-1}})),'aria-label':'Приблизить'},'+'),h('button',{type:'button',class:'b muscle-3d-zoom',onclick:()=>window.dispatchEvent(new CustomEvent('muscle3d:zoom',{detail:{delta:1}})),'aria-label':'Отдалить'},'−'),h('button',{type:'button',class:'b muscle-3d-reset',onclick:()=>window.dispatchEvent(new CustomEvent('muscle3d:reset'))},'Сбросить'));
  viewer.append(viewerControls);
  figures.append(viewer);
  const loadMap={chest:cur['Грудь'].sets,shoulders:cur['Плечи'].sets+cur['Передняя дельта'].sets+cur['Средняя дельта'].sets+cur['Задняя дельта'].sets,biceps:cur['Бицепс'].sets,triceps:cur['Трицепс'].sets,lats:cur['Широчайшие'].sets,'middle back':cur['Спина'].sets,'lower back':cur['Спина'].sets,quadriceps:cur['Квадрицепсы'].sets,hamstrings:cur['Бицепс бедра'].sets,glutes:cur['Ягодицы'].sets,calves:cur['Икры'].sets,abdominals:cur['Пресс'].sets,forearms:cur['Предплечья'].sets,traps:cur['Трапеции'].sets};
  const closeMuscleCard=()=>{document.querySelector('.muscle-detail-overlay')?.remove();document.removeEventListener('keydown',muscleCardEscape);window.dispatchEvent(new CustomEvent('muscle3d:restore-view'))};
  const muscleCardEscape=event=>{if(event.key==='Escape')closeMuscleCard()};
  const status=h('p',{class:'atlas-status',role:'status'},'Загружаем анатомическую модель…');
  viewer.append(status);
  const signal=viewListeners.signal;
  const onStatus=message=>{
   status.textContent=message;
   status.hidden=!message;
  };
  const loadViewer=()=>import('./muscle-3d.js').then(({mountMuscle3D})=>mountMuscle3D(viewer,{loads:loadMap,signal,onStatus,onSelect:info=>{
   const group=info.group||'',rawLabel=String(info.label||'').trim().toLowerCase(),labelGroup=({'vastus medialis muscle':'Квадрицепсы','vastus lateralis muscle':'Квадрицепсы','rectus femoris muscle':'Квадрицепсы','biceps femoris muscle':'Бицепс бедра','semitendinosus muscle':'Бицепс бедра','semimembranosus muscle':'Бицепс бедра','gluteus maximus muscle':'Ягодицы','gluteus medius muscle':'Ягодицы','gluteus minimus muscle':'Ягодицы','gastrocnemius muscle':'Икры','soleus muscle':'Икры','tibialis anterior muscle':'Икры','rectus abdominis muscle':'Пресс','external oblique muscle':'Пресс','internal oblique muscle':'Пресс','erector spinae muscle':'Спина','pectoralis major muscle':'Грудь','sternocostal head of pectoralis major muscle':'Грудь','clavicular head of pectoralis major muscle':'Грудь','latissimus dorsi muscle':'Широчайшие','trapezius muscle':'Трапеции','deltoid muscle':'Плечи','biceps brachii muscle':'Бицепс','triceps brachii muscle':'Трицепс'})[rawLabel],groupName=({chest:'Грудь',shoulders:'Плечи',biceps:'Бицепс',triceps:'Трицепс',lats:'Широчайшие','middle back':'Спина','lower back':'Спина',quadriceps:'Квадрицепсы',hamstrings:'Бицепс бедра',glutes:'Ягодицы',calves:'Икры',abdominals:'Пресс',forearms:'Предплечья',traps:'Трапеции',neck:'Мышцы шеи',abductors:'Отводящие мышцы бедра',adductors:'Приводящие мышцы бедра'})[group]||labelGroup||'Мышцы',label=localizedMuscleLabel(info.label,groupName);

   const item=cur[groupName]||{sets:0,exercises:new Map()};
   document.querySelector('.muscle-detail-overlay')?.remove();
   const overlay=h('div',{class:'muscle-detail-overlay',role:'presentation',onclick:event=>{if(event.target===overlay)closeMuscleCard()}});
   const card=h('section',{class:'muscle-detail-card',role:'dialog','aria-modal':'true','aria-labelledby':'muscle-detail-title'});
   const close=h('button',{type:'button',class:'muscle-detail-close','aria-label':tr('Закрыть'),onclick:closeMuscleCard},'×');
   const head=h('div',{class:'muscle-detail-head'},h('div',{},h('span',{class:'muscle-detail-eyebrow'},tr('АНАТОМИЧЕСКАЯ КАРТА')),h('h3',{id:'muscle-detail-title'},label),h('p',{},tr(groupName))));
   const stat=h('div',{class:'muscle-detail-stat'},h('strong',{},formatMuscleLoadValue(item.sets)),h('span',{},tr('подходов за выбранный период')));
   card.append(close,head,stat);
   if(item.exercises&&item.exercises.size){
    const list=h('div',{class:'muscle-detail-exercises'},h('h4',{},tr('Упражнения')));
    [...item.exercises.entries()].forEach(([name,value])=>{
     const row=h('button',{type:'button',class:'muscle-detail-exercise','aria-label':tr('Открыть статистику упражнения')+': '+tr(name),onclick:()=>{closeMuscleCard();sel=name;progressRange='all';render();document.querySelector('#v')?.scrollIntoView({behavior:'smooth',block:'start'})}},h('span',{},tr(name)),h('b',{},formatMuscleLoadValue(typeof value==='number'?value:value?.sets??'')),h('small',{},'↗'));
     list.append(row);
    });
    card.append(list);
   }else card.append(h('p',{class:'muscle-detail-empty'},tr('За выбранный период нагрузка на эту мышцу не зарегистрирована.')));
   overlay.append(card);document.body.append(overlay);document.addEventListener('keydown',muscleCardEscape,{signal});close.focus();
  }})).catch(()=>onStatus('Модель недоступна. Нагрузка по мышцам показана ниже.'));
  const visible=new IntersectionObserver(entries=>{
   if(!entries.some(entry=>entry.isIntersecting))return;
   visible.disconnect();
   if(!signal.aborted)loadViewer();
  },{rootMargin:'200px'});
  visible.observe(viewer);
  signal.addEventListener('abort',()=>{
   visible.disconnect();
   document.querySelector('.muscle-detail-overlay')?.remove();
  },{once:true});
  const attribution=h('small',{class:'anatomy-attribution'},'3D-модель: Free Muscle · Z-Anatomy / BodyParts3D · CC BY-SA 4.0');
  wrap.append(figures,attribution);
  const legend=h('div',{class:'anatomy-legend'});
  cards.forEach(x=>legend.append(h('button',{type:'button',class:'anatomy-legend-item'+(muscleDetail===x.g?' active':''),onclick:()=>{muscleDetail=muscleDetail===x.g?'':x.g;render()}},h('i',{style:'opacity:'+(.25+.75*x.sets/max)}),h('span',{},x.g),h('b',{},formatMuscleLoadValue(x.sets)))));
  wrap.append(legend);return wrap;
 };

 const delta=(a,b)=>b===0?(a===0?'—':'+∞'):(a>=b?'+':'')+((a-b)/b*100).toFixed(0)+'%';
 const names={week:'Последние 7 дней',month:'Последние 30 дней',quarter:'Последние 3 месяца',all:'Всё время'};
 const controls=h('div',{class:'row muscle-range-controls',style:'flex-wrap:wrap'},...['week','month','quarter','all'].map(k=>h('button',{class:'b '+(muscleRange===k?'p':''),onclick:()=>{muscleRange=k;muscleDetail='';render()}},names[k])));
 if(!cards.length)return h('section',{class:'muscle-analytics'},h('h3',{},'Нагрузка по мышечным группам'),controls,h('p',{class:'mut'},'За выбранный период тренировок пока нет.'));
 const avg=total/Math.max(1,cards.filter(x=>x.sets).length),low=cards.filter(x=>x.sets>0&&x.sets<avg*.45);
 const insight=low.length?'Обрати внимание на '+low.map(x=>x.g).join(', ')+': подходов меньше среднего среди тренируемых групп. Это ориентир, а не диагноз дисбаланса — учитывай косвенную нагрузку и восстановление.':'Распределение подходов относительно равномерно среди задействованных групп. Учитывай также косвенную нагрузку и восстановление.';
 const rows=cards.map(x=>{const open=muscleDetail===x.g,ex=[...x.exercises.entries()].sort((a,b)=>b[1].sets-a[1].sets).map(([n,v])=>h('div',{class:'muscle-exercise-row'},h('span',{},n),h('b',{},formatMuscleLoadValue(v.sets)+' подх.'),h('small',{},v.volume?Math.round(v.volume).toLocaleString('ru-RU')+' кг·повт.':'—')));return h('div',{class:'muscle-row'},h('button',{type:'button',class:'muscle-row-toggle','aria-expanded':String(open),onclick:()=>{muscleDetail=open?'':x.g;render()}},h('b',{},x.g),h('span',{},formatMuscleLoadValue(x.sets)+' подх.'),h('span',{},open?'−':'+')),h('div',{class:'muscle-track'},h('span',{class:'muscle-fill',style:'width:'+Math.max(3,x.sets/max*100)+'%'})),h('div',{class:'muscle-row-meta'},h('span',{},x.workouts.size+' трен.'),h('span',{},x.exercises.size+' упр.'),h('span',{},'к прошлому периоду: '+delta(x.sets,x.previous.sets)),h('span',{},'объём '+Math.round(x.volume).toLocaleString('ru-RU')+' кг·повт.')),open?h('div',{class:'muscle-detail'},...ex):null)});
 const compareOptions=groups.filter(g=>cur[g].sets>0||compareMuscles.includes(g));
 compareMuscles=compareMuscles.filter(g=>groups.includes(g));
 const compareMax=Math.max(1,...compareMuscles.map(g=>cur[g].sets));
 const comparePanel=h('section',{class:'muscle-compare-panel'},
  h('div',{class:'muscle-compare-heading'},h('div',{},h('h3',{},'Сравнение мышечной нагрузки'),h('p',{class:'mut'},'Выбери группы, чтобы сопоставить прямую и косвенную работу за один период.'))),
  h('div',{class:'muscle-compare-picker','aria-label':'Выбор мышц для сравнения'},...compareOptions.map(g=>h('button',{type:'button',class:'b muscle-compare-chip'+(compareMuscles.includes(g)?' p':''),'aria-pressed':String(compareMuscles.includes(g)),onclick:()=>{compareMuscles=compareMuscles.includes(g)?compareMuscles.filter(x=>x!==g):[...compareMuscles,g];render()}},g))),
  compareMuscles.length?h('div',{class:'muscle-compare-results'},...compareMuscles.map(g=>{
   const item=cur[g],direct=item.directSets,indirect=item.indirectSets,totalEquivalent=item.sets,scale=Math.max(1,direct+indirect);
   return h('article',{class:'muscle-compare-card'},
    h('div',{class:'muscle-compare-card-head'},h('strong',{},g),h('b',{},formatMuscleLoadValue(totalEquivalent)+' экв. подхода')),
    h('div',{class:'muscle-compare-stacked','aria-label':'Прямая и косвенная нагрузка'},h('span',{class:'muscle-compare-direct',style:'width:'+(direct/scale*100)+'%'}),h('span',{class:'muscle-compare-indirect',style:'width:'+(indirect/scale*100)+'%'})),
    h('div',{class:'muscle-compare-legend'},h('span',{},h('i',{class:'direct-dot'}),'Прямая: '+formatMuscleLoadValue(direct)),h('span',{},h('i',{class:'indirect-dot'}),'Косвенная: '+formatMuscleLoadValue(indirect))),
    h('p',{class:'mut'},item.exercises.size+' упражн. · '+item.workouts.size+' тренировок'));
  })):h('p',{class:'mut'},'Выбери хотя бы одну мышечную группу для сравнения.'),
  h('p',{class:'muscle-footnote'},'Эквивалентные подходы — оценочная модель: прямой подход учитывается полностью, косвенный умножается на коэффициент упражнения. Это ориентир, а не измерение реальной физиологической нагрузки.')
 );
 return h('section',{class:'muscle-analytics'},h('div',{class:'muscle-analytics-title'},h('div',{},h('h3',{},'Нагрузка по мышечным группам'),h('p',{class:'mut'},names[muscleRange])),h('span',{class:'muscle-total'},formatMuscleLoadValue(total)+' экв. подхода')),controls,muscleMap(),comparePanel,h('div',{class:'muscle-bars'},...rows),h('div',{class:'muscle-balance'},h('b',{},'Баланс нагрузки'),h('p',{class:'muscle-insight'},insight)),h('p',{class:'muscle-footnote'},'Сравнение с предыдущим периодом такой же длительности. Тоннаж учитывает коэффициент участия мышцы; вес тела не включён.'));
}

let historyMonth=new Date(),historySelected='';
historyMonth.setDate(1);

function calendarActions(date,plan,logs){
 const workout=S.workouts.find(w=>w.id===plan?.id);
 const done=planCompleted(plan,logs);
 const picker=h('select',{'aria-label':'Тренировка','data-customized':'true'},
  h('option',{value:''},'Свободная тренировка'),
  S.workouts.map(w=>h('option',{value:w.id,selected:w===workout},w.name)));
 const selected=()=>S.workouts.find(w=>w.id===picker.value)||{name:'Свободная тренировка',ex:[]};
 function updatePlan(value){
  const plans={...S.settings.calendarPlans};
  if(value)plans[date]={id:value.id||null,name:value.name};
  else delete plans[date];
  const original=S.settings;
  S.settings={...original,calendarPlans:plans};
  if(!save())S.settings=original;
  render();
 }
 function record(){
  startSess(selected(),date);
 }
 const past=date<today();
 return h('div',{class:'calendar-actions'},
  plan&&h('strong',{},(done?'✓ Выполнено: ':'План: ')+plan.name),
  plan?.id&&!workout&&!done&&h('p',{class:'mut'},'Шаблон удалён. Выбери другую тренировку.'),
  S.workouts.length?picker:null,
  date<=today()&&h('button',{class:'b p',onclick:record},'Записать тренировку'),
  !past&&!done&&h('button',{class:'b',onclick:()=>updatePlan(selected())},plan?'Изменить план':'Запланировать'),
  plan&&!done&&h('button',{class:'x',onclick:()=>updatePlan(null)},'Отменить план'));
}

function historyCalendar(){
 const locale=S.settings.language||'ru';
 const pad=n=>String(n).padStart(2,'0');
 const y=historyMonth.getFullYear(),m=historyMonth.getMonth();
 const month=y+'-'+pad(m+1),now=today();
 const plans=S.settings.calendarPlans||{};
 const goal=weeklyGoal();
 const {days,totals,completed,streak}=calendarStats(S.logs,month,now,goal);
 const stat=(label,value)=>h('div',{},h('b',{},String(value)),h('span',{},label));
 const summary=h('div',{class:'calendar-summary'},
  stat('Тренировки',totals.workouts),stat('Подходы',totals.sets),stat('Объём',formatWeight(totals.volume)));
 const weekly=h('div',{class:'calendar-week'},
  h('label',{},'Цель на неделю',h('select',{'data-customized':'true',onchange:e=>{
   S.settings.weeklyGoal=Number(e.target.value);S.profile.days=e.target.value;save();render();
  }},Array.from({length:7},(_,i)=>h('option',{value:i+1,selected:i+1===goal},String(i+1))))),
  h('span',{},tr('Выполнено')+' '+completed+'/'+goal),h('strong',{},tr('Серия')+' '+streak+' '+tr('нед.')));
 function moveMonth(delta){
  historyMonth.setMonth(m+delta,1);
  historySelected='';
  render();
 }
 const nav=h('div',{class:'history-calendar-head'},
  h('button',{type:'button',class:'calendar-nav','aria-label':'Предыдущий месяц',onclick:()=>moveMonth(-1)},'‹'),
  h('strong',{},historyMonth.toLocaleDateString(locale,{month:'long',year:'numeric'})),
  h('button',{type:'button',class:'calendar-nav','aria-label':'Следующий месяц',onclick:()=>moveMonth(1)},'›'));
 const weekdays=Array.from({length:7},(_,i)=>new Date(2024,0,1+i).toLocaleDateString(locale,{weekday:'short'}));
 const offset=(new Date(y,m,1).getDay()+6)%7,total=new Date(y,m+1,0).getDate();
 const cells=Array.from({length:offset},()=>h('span',{class:'history-calendar-empty'}));
 for(let d=1;d<=total;d++){
  const date=month+'-'+pad(d),day=days.get(date),plan=plans[date];
  const planned=plan&&!planCompleted(plan,day?.logs||[]);
  const classes=['history-calendar-day'];
  if(day)classes.push('has-workout','load-'+Math.min(3,Math.ceil(day.sets/5)));
  if(planned)classes.push('planned');
  if(date===historySelected)classes.push('selected');
  const label=[date,day&&('Подходы: '+day.sets),planned&&('План: '+plan.name),day?.records.length?'Рекорд':''].filter(Boolean).join(', ');
  cells.push(h('button',{class:classes.join(' '),'aria-label':label,'aria-current':date===now?'date':null,
   'aria-pressed':String(date===historySelected),onclick:()=>{historySelected=date;render()}},
   h('span',{},String(d)),day?h('i',{class:'history-calendar-dot'}):null,
   day?.records.length?h('span',{class:'calendar-trophy','aria-hidden':'true'},'🏆'):null));
 }
 const day=days.get(historySelected),logs=day?.logs||[],details=[];
 if(historySelected){
  details.push(h('div',{class:'history-day-title'},h('div',{},h('h3',{},new Date(historySelected+'T12:00:00').toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long',year:'numeric'})),h('span',{class:'mut'},logs.length?logs.length+' тренировок':'Нет тренировок')),h('button',{type:'button',class:'history-modal-close','aria-label':'Закрыть',onclick:()=>{historySelected='';render()}},'×')));
  details.push(calendarActions(historySelected,plans[historySelected],logs));
  for(const record of day?.records||[]){
   const value=recordText(record);
   details.push(h('p',{class:'calendar-record'},'🏆 ',tr(record.exercise),' · ',value));
  }
  if(!logs.length&&historySelected<=now)details.push(h('p',{class:'mut'},'В этот день тренировок не записано.'));
  logs.forEach(log=>{
   const entries=log.entries||[],totals=workoutStats(entries),volume=totals.volume,sets=totals.sets;
   const exercises=entries.map(e=>h('div',{class:'history-exercise'},h('strong',{},e.ex),e.partner&&h('small',{class:'pair-label'},pairText(e)),h('div',{class:'history-set-list'},...(e.sets||[]).map((set,i)=>h('span',{class:'history-set-chip'},(i+1)+'. '+setText(set)))),e.feeling?h('small',{class:'mut'},'Ощущение: '+({easy:'Легко',normal:'Нормально',hard:'Тяжело'}[e.feeling]||e.feeling)):null,e.note&&exerciseMemo(e.note)));
   details.push(h('article',{class:'history-workout-card'},h('div',{class:'history-workout-summary'},h('h4',{},log.name||'Тренировка'),h('span',{},entries.length+' упражн. · '+sets+' подходов')),h('div',{class:'history-workout-stats'},
    log.durationSeconds!=null&&h('span',{class:'history-duration'},tr('Время')+' · '+clockText(log.durationSeconds)),
    totals.seconds&&h('span',{},tr('На время')+' · '+clockText(totals.seconds)),
    totals.warmups&&h('span',{},tr('Разминка')+' · '+totals.warmups),
    h('span',{},'Объём: '+formatWeight(volume)),h('button',{class:'b',onclick:()=>editSession(log)},'Изменить'),
    h('button',{class:'b',onclick:()=>repeatSession(log)},'Повторить'),
    entries.length>0&&h('button',{class:'b',onclick:()=>createPlanFromLog(log)},'В план'),
    h('button',{class:'b',onclick:()=>ask(sessText(log))},'Тренеру'),h('button',{type:'button',class:'x',onclick:()=>{if(confirm('Удалить эту тренировку из журнала?')){S.logs=S.logs.filter(x=>x!==log);save();render()}}},'Удалить')),log.note&&h('p',{class:'workout-note'},log.note),...exercises));
  });
 }
 const calendar=h('section',{class:'history-calendar-card'},
  h('div',{class:'history-calendar-heading'},h('h3',{},'История тренировок'),
   h('button',{class:'b',onclick:()=>{
    historyMonth=new Date();historyMonth.setDate(1);historySelected=today();render();
   }},'Сегодня')),
  weekly,nav,summary,
  h('div',{class:'history-calendar-grid'},...weekdays.map(x=>h('span',{class:'history-calendar-weekday'},x)),...cells),
  h('div',{class:'calendar-key'},h('span',{},h('i',{class:'calendar-scale'}),'Больше подходов'),h('span',{},h('i',{class:'calendar-plan-key'}),'План'),h('span',{},'🏆 Рекорд')));
 if(historySelected&&window.matchMedia('(max-width: 520px)').matches){
  const backdrop=h('button',{type:'button',class:'history-modal-backdrop','aria-label':'Закрыть карточку тренировки',onclick:()=>{historySelected='';render()}});
  const modal=h('section',{class:'history-day-details is-open'},...details);
  document.body.append(backdrop,modal);
 }else{
  if(historySelected)calendar.append(h('section',{class:'history-day-details'},...details));
 }
 return calendar;
}

let progressRange='week',progressPickerOpen=false,progressPickerQuery='';
function progressExercisePicker(exs){
 // The modal must be attached to body: transformed app containers can trap position:fixed.
 document.querySelector('.progress-exercise-overlay')?.remove();
 const wrap=h('div',{class:'progress-exercise-picker'});
 const trigger=h('button',{type:'button',class:'progress-exercise-trigger','aria-haspopup':'dialog','aria-expanded':String(progressPickerOpen),onclick:()=>{progressPickerOpen=true;progressPickerQuery='';render()}},h('span',{},sel||'Выбрать упражнение'),h('span',{class:'progress-exercise-chevron'},'▾'));
 wrap.append(trigger);
 if(!progressPickerOpen)return wrap;
 const list=h('div',{class:'progress-exercise-options',role:'listbox'});
 const search=h('input',{type:'search',class:'progress-exercise-search',placeholder:'Поиск упражнения','aria-label':'Поиск упражнения',value:progressPickerQuery,oninput:e=>{progressPickerQuery=e.target.value;fillOptions()}});
 const fillOptions=()=>{
  const q=progressPickerQuery.trim().toLocaleLowerCase();
  const filtered=exs.filter(name=>(name+' '+tr(name)).toLocaleLowerCase().replaceAll('ё','е').includes(q.replaceAll('ё','е')));
  list.replaceChildren(...(filtered.length?filtered.map(name=>h('button',{type:'button',class:'progress-exercise-option'+(name===sel?' is-selected':''),role:'option','aria-selected':String(name===sel),onclick:()=>{sel=name;progressPickerOpen=false;progressPickerQuery='';render()}},name)): [h('p',{class:'progress-exercise-empty'},'Ничего не найдено')]));
 };
 fillOptions();
 const count=h('p',{class:'progress-exercise-count'},exs.length+' упражнений');
 const dialog=h('section',{class:'progress-exercise-dialog',role:'dialog','aria-modal':'true','aria-label':'Выбор упражнения'},
  h('div',{class:'progress-exercise-dialog-head'},h('strong',{},'Выбрать упражнение'),h('button',{type:'button',class:'progress-exercise-close','aria-label':'Закрыть',onclick:()=>{progressPickerOpen=false;render()}},'×')),
  search,list,count);
 const overlay=h('div',{class:'progress-exercise-overlay',onclick:e=>{if(e.target===overlay){progressPickerOpen=false;render()}}},dialog);
 document.body.append(overlay);
 return wrap;
}
function progressView(...content){
 return h('div',{class:'progress-layout'},
  h('section',{class:'progress-overview'},historyCalendar(),body()),
  h('section',{class:'progress-analysis'},h('h2',{},'Прогресс'),...content));
}

function progress(){
 const exs=[...new Set(S.logs.flatMap(l=>l.entries.map(e=>e.ex)))];
 if(!exs.length)return progressView(h('p',{class:'mut'},'Здесь появятся рекорды и графики после первой записанной тренировки.'),h('button',{class:'b p',onclick:()=>go('log')},'Записать тренировку'));
 if(!exs.includes(sel))sel=exs[0];
 const currentEnd=today(),cutoffISO=dateOffset(currentEnd,-6);
 const historyFor=timed=>S.logs.map(l=>({l,en:{sets:l.entries.filter(e=>e.ex===sel)
  .flatMap(e=>e.sets).filter(set=>!set.warmup&&(set.seconds!=null)===timed)}})).filter(x=>x.en.sets.length);
 const fullHist=historyFor(false);
 const timedHistory=historyFor(true).filter(x=>progressRange!=='week'||(x.l.date>=cutoffISO&&x.l.date<=currentEnd));
 const hist=progressRange==='week'?fullHist.filter(x=>x.l.date>=cutoffISO&&x.l.date<=currentEnd):fullHist;
 const all=hist.flatMap(x=>x.en.sets),hasW=all.some(s=>s.w>0);
 const st=(l,v,c)=>h('div',{class:'stat '+(c||'')},h('span',{class:'stat-label'},l),h('b',{},v));
  const stCount=(l,n)=>h('div',{class:'stat stat-count'},h('span',{class:'stat-label'},l),h('b',{},String(n)),h('small',{},'тренировок'));
 const currentStart=dateOffset(currentEnd,-29),prevStart=dateOffset(currentEnd,-59);
 const cur=fullHist.filter(x=>x.l.date>=currentStart&&x.l.date<=currentEnd);
 const prev=fullHist.filter(x=>x.l.date>=prevStart&&x.l.date<currentStart);
 const metric=arr=>arr.flatMap(x=>x.en.sets).reduce((m,z)=>Math.max(m,hasW?e1(z.w,z.r):z.r),0);
 const volume=arr=>arr.flatMap(x=>x.en.sets).reduce((v,z)=>v+(hasW?z.w:1)*z.r,0);
 const change=(x,y)=>y===0?(x===0?'0%':'—'):((x-y)/y*100).toFixed(1)+'%';
 const currentMetric=metric(cur),previousMetric=metric(prev);
 const metricDisplay=value=>value?(hasW?formatWeight(value):value):'—';
 const comparison=h('div',{class:'card'},h('h3',{},'Сравнение за 30 дней'),h('div',{class:'stats comparison-stats'},stCount('Текущий период',cur.length),stCount('Предыдущий',prev.length),st(hasW?'Максимум (Эпли)':'Лучшие повторы',metricDisplay(currentMetric)),st('Предыдущий максимум',metricDisplay(previousMetric)),st('Изменение максимума',change(currentMetric,previousMetric)),st('Изменение объёма',change(volume(cur),volume(prev)))));
 const controls=h('div',{class:'row',style:'flex-wrap:wrap;margin:10px 0'},
  h('button',{class:'b '+(progressRange==='week'?'p':''),onclick:()=>{progressRange='week';render()}},'Последние 7 дней'),
  h('button',{class:'b '+(progressRange==='all'?'p':''),onclick:()=>{progressRange='all';render()}},'Всё время'));
 const durationSets=timedHistory.flatMap(x=>x.en.sets);
 let durationPanel=null;
 if(durationSets.length){
  const points=timedHistory.map(x=>({d:fd(x.l.date),v:Math.max(...x.en.sets.map(s=>s.seconds))}));
  const best=durationSets.reduce((a,b)=>a.seconds>b.seconds?a:b);
  durationPanel=h('div',{class:'duration-progress'},h('div',{class:'stats'},
   st('Лучшее время',clockText(best.seconds),'pr'),st('Вес в лучшем подходе',formatWeight(best.w)),
   st('Всего времени',clockText(durationSets.reduce((sum,set)=>sum+set.seconds,0))),st('Подходы',durationSets.length)),
   h('div',{class:'card'},h('p',{class:'mut'},'Лучший подход, секунды'),chart(points,tr('Секунды'))));
 }
 if(!all.length)return progressView(progressExercisePicker(exs),controls,durationPanel||h('p',{class:'mut'},'За выбранный период нет рабочих подходов.'),durationPanel&&muscleAnalytics());
 const chartPts=hist.map(x=>({d:fd(x.l.date),v:hasW?displayWeight(Math.max(...x.en.sets.map(s=>e1(s.w,s.r)))):Math.max(...x.en.sets.map(s=>s.r))}));
 const mw=Math.max(...all.map(s=>s.w)),mr=Math.max(...all.map(s=>s.r)),vol=volume(hist);
 return progressView(progressExercisePicker(exs),controls,durationPanel,
  h('div',{class:'stats'},hasW?st('Рекорд веса',formatWeight(mw),'pr'):st('Рекорд повторов',mr,'pr'),hasW?st('Расчётный максимум на 1 раз',formatWeight(Math.max(...all.map(s=>e1(s.w,s.r))))):st('Подходы',all.length),st('Объём за период',hasW?formatWeight(vol):vol+' повт.'),st('Тренировок с ним',hist.length)),
  comparison,h('div',{class:'card'},h('p',{class:'mut',style:'margin:0 0 6px'},hasW?'Расчётный максимум на 1 раз по формуле Эпли, '+weightUnit():'Лучший подход, повторы'),chart(chartPts,hasW?'расчётный максимум':'повторы')),muscleAnalytics());
}
const COACH_SYS='Ты персональный тренер по силовым тренировкам в приложении-дневнике. Отвечай по-русски, коротко и конкретно (до 200 слов), с цифрами из записей пользователя. Давай рекомендации по прогрессии нагрузки, объёму, отдыху и балансу групп мышц, учитывая цель, опыт и ограничения из профиля. Без Markdown-разметки: обычный текст, короткие списки через тире. Не ставь диагнозов; при боли, травмах или хронических заболеваниях советуй очную консультацию врача или тренера. Если данных мало, скажи об этом и предложи, что записывать.';
const CH={msgs:[],busy:false,err:'',prov:'auto'};let cDraft='';
const sx=e=>e.ex+': '+e.sets.map(setText).join(', ');
const sessText=l=>'Оцени мою тренировку от '+fd(l.date)+' «'+l.name+'»: '+l.entries.map(sx).join('; ')+'. Сравни с предыдущими записями: что получилось хорошо и что изменить в следующий раз?';
const planText=w=>'Оцени мой план «'+w.name+'»: '+w.ex.join(', ')+'. Сбалансирован ли он для моей цели? Что добавить или убрать?';
function ctx(){
 const p=S.profile||{};
 const L=['Профиль: '+([['имя',p.name],['пол',p.sex],['возраст',p.age],['рост, см',p.h],['цель',Array.isArray(p.goal)?p.goal.join(', '):p.goal],['опыт',p.exp],['тренировок в неделю',p.days],['травмы и ограничения',p.inj],['талия, см',p.waist],['грудь, см',p.chest],['бёдра, см',p.hips],['бицепс, см',p.arm]].filter(x=>x[1]).map(x=>x[0]+': '+x[1]).join('; ')||'не заполнен')];
 L.push('Вес тела, кг: '+(S.body.slice(-10).map(b=>b.w+' ('+b.date+')').join(', ')||'нет записей'));
 L.push('Планы: '+(S.workouts.map(w=>w.name+' ['+w.ex.join(', ')+']').join('; ')||'нет'));
 L.push('Последние тренировки (вес×повторы):');
 S.logs.slice(-15).forEach(l=>L.push(l.date+' '+l.name+': '+l.entries.map(e=>sx(e)+(e.feeling?' ['+({easy:'легко',normal:'нормально',hard:'тяжело'}[e.feeling]||e.feeling)+']':'')).join(' | ')));
 if(!S.logs.length)L.push('нет записей');
 return L.join('\n');
}
const useWorker=!['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&!location.hostname.endsWith('.onrender.com');
const coachEndpoint=useWorker?'https://training-journal-api.ts9187814243.workers.dev/api/coach':'/api/coach';
async function ask(text){
 if(CH.busy)return;
 libraryOpen=false;
 CH.msgs.push({r:'u',t:text},{r:'a',t:''});CH.busy=true;CH.err='';tab='coach';render();window.scrollTo({top:document.body.scrollHeight});
 const ai=CH.msgs[CH.msgs.length-1];
 try{
  const response=await fetch(coachEndpoint,{signal:AbortSignal.timeout(60000),method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text,provider:CH.prov,history:CH.msgs.slice(-12,-2).map(m=>({role:m.r==='u'?'user':'assistant',content:m.t})),context:ctx(),language:S.settings.language||'ru'})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Не удалось получить ответ от ИИ-тренера.');
  ai.t=data.reply||'Модель вернула пустой ответ.';
  ai.structured=data.structured&&data.structured.version===1?data.structured:null;
  ai.provider=data.provider;
 }catch(e){CH.err=e.name==='TimeoutError'?'Тренер не ответил за минуту. Попробуй ещё раз.':e.message||'Ошибка соединения с сервером.';if(!cDraft)cDraft=text;if(!ai.t&&CH.msgs.at(-1)===ai)CH.msgs.pop()}
 CH.busy=false;if(tab==='coach'){render();window.scrollTo({top:document.body.scrollHeight})}
}
function provSel(){if(!useWorker)return null;const s=h('select',{'aria-label':'Провайдер ИИ',style:'width:auto'},[['auto','Автоматически (Cloudflare AI → Groq)'],['cloudflare','Cloudflare Workers AI'],['groq','Groq']].map(([k,t])=>h('option',{value:k,selected:CH.prov===k},t)));s.addEventListener('change',()=>{CH.prov=s.value;render()});return s}

// Каталог готовых программ тренировок
let libraryOpen=false,libraryFilter='Все';
function trainingLibraryV(){
 const categories=['Все',...new Set(TRAINING_LIBRARY.map(p=>p.cat))];
 const {preview}=planViews();
 const list=h('div',{class:'catalog-grid'});
 const search=h('input',{type:'search',placeholder:'Поиск упражнения','aria-label':'Поиск упражнения'});
 const filters=h('div',{class:'chips'});
 function fill(){
  const normalize=text=>text.toLocaleLowerCase().replaceAll('ё','е');
  const query=normalize(search.value.trim());
  const items=TRAINING_LIBRARY.filter(p=>(libraryFilter==='Все'||p.cat===libraryFilter)&&
    [p.name,...p.ex].some(name=>normalize(name+' '+tr(name)).includes(query)));
  list.replaceChildren(...items.map(p=>h('button',{class:'catalog-item',onclick:()=>preview(p)},
   h('strong',{},p.name,icon('open',18)),h('span',{},p.ex.map(tr).join(' · ')))));
  if(!items.length)list.append(h('p',{class:'mut'},'Ничего не найдено'));
  Array.from(filters.children).forEach((btn,i)=>btn.setAttribute('aria-pressed',String(categories[i]===libraryFilter)));
 }
 for(const cat of categories)filters.append(h('button',{class:'b',onclick:()=>{libraryFilter=cat;fill()}},cat));
 search.addEventListener('input',fill);
 fill();
 return h('div',{class:'catalog'},h('div',{class:'block-title'},h('h2',{},'Готовые программы'),
  h('button',{class:'action-link',onclick:()=>{libraryOpen=false;render()}},'← Назад')),search,filters,list);
}

function coachV(){
 if(libraryOpen)return trainingLibraryV();
 const inp=h('input',{placeholder:'Спросите тренера','aria-label':'Сообщение тренеру',value:cDraft,enterkeyhint:'send'});
 inp.addEventListener('input',()=>cDraft=inp.value);
 const send=()=>{const t=inp.value.trim();if(t&&!CH.busy){cDraft='';ask(t)}};
 inp.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();send()}});
 const off=CH.busy;
 return h('div',{},h('button',{class:'workout-library-tile',onclick:()=>{libraryOpen=true;render()}},h('span',{class:'workout-library-icon'},icon('dumbbell',26)),h('span',{class:'workout-library-copy'},h('strong',{},'Каталог программ'),h('small',{},'Готовые тренировки')),h('span',{class:'workout-library-arrow'},'→')),h('div',{class:'row',style:'justify-content:space-between;margin-top:20px'},h('h2',{style:'margin:0'},'ИИ-тренер'),provSel()),
  h('div',{class:'aic'},h('span',{class:'spark'},icon('coach',34)),h('p',{class:'mut',style:'margin:0'},'Тренер видит ваш профиль, вес тела, планы и последние тренировки, когда вы отправляете сообщение. Это не медицинская консультация.')),

  h('div',{class:'chips'},['Проанализируй мой прогресс','Составь план на неделю','Какие веса взять в следующий раз?','Чего не хватает в моих тренировках?'].map(t=>h('button',{class:'b',disabled:off,onclick:()=>ask(t)},t))),
  CH.msgs.map((m,i)=>{
   const last=CH.busy&&i===CH.msgs.length-1;
   const bubble=h('div',{class:'msg '+m.r,id:last?'stream':null});
   if(m.r==='a'&&m.t){
    const previous=CH.msgs.slice(0,i).reverse().find(x=>x.r==='u');
    bubble.append(renderCoachMessage(m,{
     onCopy:()=>{const value=m.t||'';if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(value).catch(()=>{});},
     onRetry:()=>{if(previous&&!CH.busy)ask(previous.t)},
     onClarify:()=>{cDraft='Уточни, пожалуйста, рекомендации из предыдущего ответа и объясни, как их применить.';render();const field=document.querySelector('#v input[aria-label="Сообщение тренеру"]');if(field)field.focus();},
     onAddPlan:()=>{
      const items=(m.structured.exercises||[]).filter(x=>x&&x.name);
      if(!items.length)return;
      const name='Рекомендации ИИ — '+new Date().toLocaleDateString();
      const prescriptions={};
      const exercises=[];
      items.forEach(item=>{
       const ex=String(item.name).trim();
       if(!ex||exercises.includes(ex))return;
       exercises.push(ex);
       const sets=(item.sets||[]).map(set=>{
        const raw=String(set.weight||'').trim(), reps=String(set.reps||'').trim();
        if(!raw||!reps)return null;
        const match=raw.match(/(-?\d+(?:[.,]\d+)?)/);
        if(!match)return null;
        let weight=Number(match[1].replace(',','.'));
        if(!Number.isFinite(weight)||weight<=0)return null;
        const unit=raw.toLowerCase();
        if(/lb|фунт/.test(unit))weight=kilograms(weight,'lb');
        return {w:String(Number(weight.toFixed(2))),r:reps};
       }).filter(Boolean);
       if(sets.length)prescriptions[ex]=sets;
      });
      if(!exercises.length)return;
      showCoachPlanConfirm(exercises,name,prescriptions);
     }
    }));
   }else bubble.textContent=m.t||(last?'Думаю…':'');
   return bubble;
  }),
  CH.err&&h('p',{class:'err'},CH.err),
  h('div',{class:'row',style:'margin-top:10px'},h('div',{class:'grow'},inp),h('button',{class:'b p',disabled:off,onclick:send},'Отправить')),
  CH.msgs.length?h('button',{class:'x',onclick:()=>{if(!CH.busy){CH.msgs=[];CH.err='';render()}}},'Очистить диалог'):null);
}
function fld(l,k,o,nm){
 const p=S.profile;
 if(k==='goal'&&o){
  const selected=Array.isArray(p.goal)?p.goal:(p.goal?[p.goal]:[]);
  p.goal=selected;
  const choices=h('div',{class:'goal-multi-options'},...o.map(x=>{
   const b=h('button',{type:'button',class:'goal-chip'+(selected.includes(x)?' is-selected':''),'aria-pressed':String(selected.includes(x)),onclick:()=>{const i=selected.indexOf(x);if(i>=0)selected.splice(i,1);else selected.push(x);p.goal=[...selected];b.classList.toggle('is-selected',selected.includes(x));b.setAttribute('aria-pressed',String(selected.includes(x)));save()}},x);
   return b;
  }));
  return h('div',{class:'fl goal-multi'},h('span',{},l),h('p',{class:'mut'},'Можно выбрать несколько вариантов.'),choices);
 }
 const el=o?h('select',{},['',...o].map(x=>h('option',{value:x,selected:x===(p[k]||'')},x?tr(x):tr('Не выбрано')))):h('input',{type:'text',inputmode:nm?'decimal':null,value:p[k]||''});
 el.addEventListener(o?'change':'input',()=>{p[k]=el.value.trim();if(k==='days')S.settings.weeklyGoal=Number(p[k]);save()});
 return h('label',{class:'fl'},l,el);
}
let settingsOpen=false;

function showWorkoutFeedbackDialog(log){
 const overlay=h('div',{class:'confirm-overlay workout-feedback-overlay',role:'presentation'});
 const dialog=h('section',{class:'confirm-dialog workout-feedback-dialog workout-exercise-feedback',role:'dialog','aria-modal':'true','aria-labelledby':'workout-feedback-title','aria-describedby':'workout-feedback-description'});
 const totals=workoutStats(log.entries);
 const summary=h('div',{class:'finish-summary'},
  log.durationSeconds!=null&&h('strong',{},clockText(log.durationSeconds)),
  h('span',{},tr('Подходы')+' · '+totals.sets),
  h('span',{},tr('Повторы')+' · '+totals.reps),
  totals.seconds&&h('span',{},tr('На время')+' · '+clockText(totals.seconds)),
  totals.warmups&&h('span',{},tr('Разминка')+' · '+totals.warmups),
  h('span',{},formatWeight(totals.volume)));
 const skipped=sess.timer?workoutStats(sess.entries,true).total-totals.sets:0;
 const title=h('h2',{id:'workout-feedback-title'},'Оцени упражнения');
 const desc=h('p',{id:'workout-feedback-description'},'Отметь, насколько тяжело далось каждое упражнение. Это поможет тренеру точнее подобрать нагрузку в следующий раз.');
 const list=h('div',{class:'workout-exercise-feedback-list'});
 const labels=[['easy','Легко'],['normal','Нормально'],['hard','Тяжело']];
 log.entries.forEach(entry=>{
  const card=h('article',{class:'workout-exercise-feedback-card'});
  const name=h('strong',{class:'workout-exercise-feedback-name'},entry.ex);
  const result=h('span',{class:'workout-exercise-feedback-result'},entry.sets.map(setText).join(' · '));
  const choices=h('div',{class:'workout-exercise-feedback-options'});
  const buttons={};
  labels.forEach(([value,label])=>{
   const btn=h('button',{class:'workout-feeling '+value+(entry.feeling===value?' selected':''),type:'button','aria-pressed':entry.feeling===value?'true':'false',onclick:()=>{
    entry.feeling=value;
    Object.entries(buttons).forEach(([key,node])=>{node.classList.toggle('selected',key===value);node.setAttribute('aria-pressed',key===value?'true':'false')});
   }},label);
   buttons[value]=btn;choices.append(btn);
  });
  card.append(name,result);
  const best=h('div',{class:'live-record'});
  liveRecord(entry,best,true)();
  card.append(best);
  if(entry.note)card.append(exerciseMemo(entry.note));
  card.append(choices);list.append(card);
 });
 const back=h('button',{class:'x',type:'button',onclick:close},'К записи');
 const skip=h('button',{class:'b',type:'button',onclick:()=>finish()},'Пропустить оценки');
 const saveBtn=h('button',{class:'b p',type:'button',onclick:()=>finish()},'Сохранить тренировку');
 function close(){overlay.remove();document.removeEventListener('keydown',onKey)}
 const active=sess;
 function finish(){
  if(!active||active!==sess||!overlay.isConnected){close();return}
  const logs=[...S.logs];
  if(sess.editing){
   const index=logs.findIndex(item=>JSON.stringify(item)===sess.original);
   if(index===-1){
    close();
    err='Исходная запись изменилась. Сохрани результат как новую тренировку.';
    sess.editing=false;
    delete sess.id;
    delete sess.original;
    render();
    return;
   }
   logs[index]={...logs[index],...log};
  }else logs.push(log);
  logs.sort((a,b)=>a.date.localeCompare(b.date));
  const previous=S.logs;
  S.logs=logs;
  if(!save()){
   S.logs=previous;
   close();
   err='Не удалось сохранить тренировку. Освободи место на устройстве.';
   render();
   return;
  }
  sel=log.entries[0].ex;

  historyMonth=new Date(log.date+'T12:00');
  historyMonth.setDate(1);
  clearSession();
  close();
  go('progress');
 }
 const onKey=e=>{if(e.key==='Escape')close()};
 dialog.append(title,summary);
 if(sess.entries.some(entry=>entry.note?.trim()&&!log.entries.some(saved=>saved.ex===entry.ex))){
  dialog.append(h('p',{class:'skipped-sets'},'Заметки к упражнениям без сохранённых подходов не войдут в историю.'));
 }
 if(skipped)dialog.append(h('p',{class:'skipped-sets'},tr('Не войдут в историю без отметки')+' · '+skipped));
 dialog.append(desc,list,h('div',{class:'confirm-actions workout-feedback-actions'},back,skip,saveBtn));overlay.append(dialog);
 overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
 document.addEventListener('keydown',onKey);document.body.append(overlay);
}
function showCoachPlanConfirm(exercises,name,prescriptions){
 const overlay=h('div',{class:'confirm-overlay coach-dialog-overlay',role:'presentation'});
 const dialog=h('section',{class:'confirm-dialog coach-confirm-dialog',role:'alertdialog','aria-modal':'true','aria-labelledby':'coach-plan-title','aria-describedby':'coach-plan-description'});
 const icon=h('div',{class:'coach-dialog-icon'},'✦');
 const title=h('h2',{id:'coach-plan-title'},'Создать план тренировки?');
 const desc=h('p',{id:'coach-plan-description'},'В план попадут '+exercises.length+' упражнений. Сохранённые ИИ веса и повторения автоматически появятся при начале тренировки.');
 const nameField=h('label',{class:'workout-name-field'},h('span',{},'Название тренировки'),h('input',{type:'text',value:name||'',maxlength:80,placeholder:'Например, грудь и трицепс','aria-label':'Название создаваемой тренировки',oninput:e=>{name=e.target.value;previewName.textContent=name.trim()||'Без названия'}}));
 const previewName=h('strong',{},name||'Без названия');
 const preview=h('div',{class:'coach-dialog-preview'},previewName,h('span',{},Object.keys(prescriptions).length+' упражнений с назначенными подходами'));
 const cancel=h('button',{class:'b',type:'button',onclick:close},'Отмена');
 const confirm=h('button',{class:'b p',type:'button',onclick:()=>{const finalName=name.trim()||'Тренировка';draft={name:finalName,ex:exercises,prescriptions};err='';close();go('plans')}},'Создать план');
 function close(){overlay.remove();document.removeEventListener('keydown',onKey)}
 const onKey=e=>{if(e.key==='Escape')close()};
 dialog.append(icon,title,desc,nameField,preview,h('div',{class:'confirm-actions'},cancel,confirm));overlay.append(dialog);
 overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
 document.addEventListener('keydown',onKey);document.body.append(overlay);confirm.focus();
}

function showDeleteAccountDialog(){
 const overlay=h('div',{class:'confirm-overlay',role:'presentation'});
 const dialog=h('section',{class:'confirm-dialog',role:'alertdialog','aria-modal':'true','aria-labelledby':'delete-account-title','aria-describedby':'delete-account-description'});
 const title=h('h2',{id:'delete-account-title'},tr('Удалить аккаунт'));
 const desc=h('p',{id:'delete-account-description'},tr('Вы действительно хотите навсегда удалить аккаунт и все тренировочные данные в облаке? Это действие нельзя отменить.'));
 const status=h('p',{class:'mut',role:'status','aria-live':'polite'});
 const cancel=h('button',{class:'b',type:'button',onclick:()=>overlay.remove()},tr('Отмена'));
 const confirm=h('button',{class:'b danger-button',type:'button',onclick:async()=>{
  if(confirm.disabled)return;
  confirm.disabled=true;cancel.disabled=true;status.textContent=tr('Удаление аккаунта…');
  try{
   const {data:{session}}=await supabase.auth.getSession();
   if(!session?.access_token)throw new Error('No active session');
   const response=await fetch('https://training-journal-api.ts9187814243.workers.dev/api/account/delete',{
    method:'POST',headers:{'Authorization':'Bearer '+session.access_token,'Content-Type':'application/json'}
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok){const diagnostic=[result.error,result.stage?'stage='+result.stage:'',result.upstreamStatus?'HTTP '+result.upstreamStatus:'',result.detail||''].filter(Boolean).join(' | ');throw new Error(diagnostic||'Delete failed');}
   clearTimeout(syncTimer);clearSession();authUser=null;S={workouts:[],logs:[],body:[],profile:{},settings:{language:'ru',theme:'dark',units:'kg',rest:90,notifications:false}};
   localStorage.removeItem(journalKey(localOwner));
   localStorage.removeItem(ownerKey);
   localOwner=null;
   pending=false;
   await supabase.auth.signOut({scope:'local'}).catch(()=>{});
   settingsOpen=false;overlay.remove();render();
  }catch(error){
   console.error('Account deletion failed:',error);
   status.textContent=tr('Не удалось удалить аккаунт. Попробуйте ещё раз.')+(error.message&&error.message!=='Delete failed'?' ('+error.message+')':'');
   confirm.disabled=false;cancel.disabled=false;
  }
 }},tr('Удалить навсегда'));
 dialog.append(title,desc,h('div',{class:'confirm-actions'},cancel,confirm),status);
 overlay.append(dialog);
 overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});
 const onKey=e=>{if(e.key==='Escape'){overlay.remove();document.removeEventListener('keydown',onKey)}};
 document.addEventListener('keydown',onKey);
 document.body.append(overlay);confirm.focus();
}
function androidUpdates(){
 const installed=Number(new URLSearchParams(location.search).get('androidVersion'));
 const status=h('p',{class:'mut',role:'status',hidden:true});
 const download=h('a',{class:'b android-apk',hidden:true,download:true},'Скачать APK');
 const update=h('a',{class:'b p android-apk',hidden:true},'Скачать и обновить');
 const check=h('button',{class:'b',type:'button',onclick:async()=>{
  check.disabled=true;
  download.hidden=true;
  update.hidden=true;
  status.hidden=false;
  status.textContent=tr('Проверяем обновления…');
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch('/downloads/android.json',{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw new Error('Release unavailable');
   const {versionCode,versionName}=await response.json();
   if(!Number.isSafeInteger(versionCode)||versionCode<1||typeof versionName!=='string'||!/^\d+(\.\d+)+$/.test(versionName)){
    throw new Error('Invalid Android release');
   }
   if(installed>=versionCode){
    status.textContent=tr('Установлена актуальная версия.');
    return;
   }
   status.textContent=tr(installed?'Доступно обновление':'Доступная версия')+' '+versionName;
   download.href='/downloads/Training-Journal-'+versionName+'.apk';
   download.hidden=false;
   if(installed>=4){
    const fallback=encodeURIComponent(download.href);
    update.href='intent://update#Intent;scheme=training-journal;package=app.trainingjournal.mobile;S.browser_fallback_url='+fallback+';end';
    update.hidden=false;
   }
  }catch{
   status.textContent=tr('Не удалось проверить обновление. Проверь подключение и попробуй ещё раз.');
  }finally{
   clearTimeout(timeout);
   check.disabled=false;
  }
 }},'Проверить обновление');
 return h('section',{class:'card'},h('h3',{},'Приложение для Android'),status,
  h('div',{class:'row android-update-actions'},check,update,download));
}
function settingsV(){
 const box=h('div',{},h('h2',{},tr('Настройки')));
 const lang=h('select',{'aria-label':tr('Язык')},LANGS.map(([v,n])=>h('option',{value:v,selected:S.settings.language===v},n)));
 lang.addEventListener('change',()=>{S.settings.language=lang.value;save();render()});
 const theme=h('select',{'aria-label':tr('Тема оформления')},[['system','Системная'],['light','Светлая'],['dark','Тёмная']].map(([v,n])=>h('option',{value:v,selected:S.settings.theme===v},tr(n))));theme.addEventListener('change',()=>{S.settings.theme=theme.value;applyTheme();save()});
 const units=h('select',{'aria-label':tr('Единицы измерения')},[['kg','Килограммы (кг)'],['lb','Фунты (lb)']].map(([v,n])=>h('option',{value:v,selected:S.settings.units===v},tr(n))));units.addEventListener('change',()=>{S.settings.units=units.value;save();render()});
 const timer=h('select',{'aria-label':tr('Таймер отдыха')},[['off',tr('Отключён')],...[30,45,60,90,120,150,180,240].map(v=>[String(v),v+' '+tr('сек.')])].map(([v,n])=>h('option',{value:v,selected:(S.settings.rest===null||S.settings.rest===0)?v==='off':String(S.settings.rest)===v},n)));timer.addEventListener('change',()=>{S.settings.rest=timer.value==='off'?null:Number(timer.value);save();render()});
 const notify=h('input',{type:'checkbox',checked:S.settings.notifications,'aria-label':tr('Уведомления')});notify.addEventListener('change',async()=>{if(notify.checked&&'Notification'in window){const p=await Notification.requestPermission();S.settings.notifications=p==='granted';if(!S.settings.notifications)notify.checked=false}else{S.settings.notifications=false;notify.checked=false}save()});
 box.append(h('div',{class:'card'},h('label',{class:'fl'},tr('Язык'),lang),h('label',{class:'fl'},tr('Тема оформления'),theme),h('label',{class:'fl'},tr('Единицы измерения'),units),h('label',{class:'fl'},tr('Таймер отдыха'),timer),h('label',{class:'fl row'},h('span',{class:'grow'},tr('Уведомления')),notify),h('p',{class:'mut'},'Уведомление отправляется при окончании таймера отдыха, пока браузер открыт. Браузер должен поддерживать уведомления.')));
 
 box.append(androidUpdates());
 if(authUser){
  const danger=h('div',{class:'card danger-zone'},
   h('h3',{},tr('Удалить аккаунт')),
   h('p',{class:'mut'},tr('Аккаунт и облачные данные будут удалены без возможности восстановления. Локальные данные в этом браузере также будут очищены.')),
   h('button',{class:'b danger-button',type:'button',onclick:showDeleteAccountDialog},tr('Удалить аккаунт')));
  box.append(danger);
 }
box.append(h('button',{class:'b',onclick:()=>{settingsOpen=false;render()}},tr('Назад в профиль')));return box;
}
function passwordEye(visible){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','21');svg.setAttribute('height','21');
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');
 svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
 const add=(tag,attrs)=>{const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const k in attrs)el.setAttribute(k,attrs[k]);svg.appendChild(el)};
 add('path',{d:'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z'});
 add('circle',{cx:'12',cy:'12',r:'3'});
 if(!visible)add('path',{d:'M3 3l18 18'});
 return svg;
}
function refreshCloudSyncDetails(details=document.getElementById('cloud-sync-details')){
 if(!details)return;
 if(!localOwner){
  details.replaceChildren();
  return;
 }
 const date=new Date(typeof lastSyncedAt==='string'?lastSyncedAt:NaN);
 const language=LANGS.find(([code])=>code===S.settings.language)?.[0]||'ru';
 const time=Number.isFinite(date.getTime())
  ?h('p',{class:'mut'},'Последняя успешная синхронизация',' · ',
      h('time',{datetime:date.toISOString()},date.toLocaleString(language,{dateStyle:'medium',timeStyle:'short'})))
  :h('p',{class:'mut'},'Время последней синхронизации пока неизвестно.');
 details.replaceChildren(time);
 if(pending)details.append(h('p',{class:'mut'},'Есть изменения, которые ещё не отправлены в облако.'));
}
function profileV(){
 if(settingsOpen)return settingsV();
 const p=S.profile,lb=S.body[S.body.length-1],hh=num(p.h),bmi=lb&&hh?(lb.w/Math.pow(hh/100,2)).toFixed(1):null;
 const syncDetails=h('div',{id:'cloud-sync-details',role:'status'});
 refreshCloudSyncDetails(syncDetails);
 const account=h('div',{class:'card'},
  h('h3',{},'Облачная синхронизация'),
  authUser
   ?h('div',{},h('p',{class:'mut'},'Вы вошли как '+authUser.email),
      h('p',{class:'mut',id:'cloud-status'},syncMessage),
      syncDetails,
      h('button',{class:'b',onclick:syncCloudData},'Повторить синхронизацию'),

      h('button',{class:'b',onclick:async()=>{
       if(pending&&!writing)await syncCloudData();
       if(pending&&!confirm('Часть записей ещё не отправлена. Они останутся на этом устройстве до следующего входа. Выйти?'))return;
       await supabase.auth.signOut();
      }},'Выйти из аккаунта'))
   :h('div',{},h('p',{class:'mut'},'Войди или создай аккаунт, чтобы хранить планы и тренировки в облаке и открывать их на других устройствах.'),
      syncDetails,
      h('label',{class:'fl'},'Электронная почта',h('input',{id:'auth-email',type:'email',autocomplete:'email',placeholder:'name@example.com'})),
      h('label',{class:'fl'},'Пароль',h('div',{class:'password-field'},h('input',{id:'auth-password',type:'password',autocomplete:'current-password',placeholder:'Не менее 6 символов'}),h('button',{type:'button',class:'password-toggle','aria-label':'Показать пароль',title:'Показать пароль',onclick:e=>{const input=document.getElementById('auth-password');const visible=input.type==='password';input.type=visible?'text':'password';e.currentTarget.setAttribute('aria-label',visible?'Скрыть пароль':'Показать пароль');e.currentTarget.title=visible?'Скрыть пароль':'Показать пароль';e.currentTarget.replaceChildren(passwordEye(visible))}},passwordEye(false)))),
      h('div',{class:'row'},
       h('button',{class:'b p',onclick:()=>{const e=document.getElementById('auth-email').value.trim(),p=document.getElementById('auth-password').value;if(!e||!p){document.getElementById('auth-status').textContent='Введи почту и пароль.';return}authAction('signin',e,p)}},'Войти'),
       h('button',{class:'b',onclick:()=>{const e=document.getElementById('auth-email').value.trim(),p=document.getElementById('auth-password').value;if(!e||!p){document.getElementById('auth-status').textContent='Введи почту и пароль.';return}authAction('signup',e,p)}},'Создать аккаунт')),
      h('p',{class:'mut',id:'auth-status'},syncMessage)));
 return h('div',{},h('h2',{},'Личный кабинет'),account,
  h('div',{class:'card'},fld('Имя','name'),fld('Пол','sex',['Мужской','Женский']),fld('Возраст','age',null,1),fld('Рост, см','h',null,1),
   fld('Цель','goal',['Набрать мышечную массу','Похудеть','Стать сильнее','Развить выносливость','Поддерживать форму']),
   fld('Опыт тренировок','exp',['Новичок','Средний','Продвинутый']),fld('Тренировок в неделю','days',['1','2','3','4','5','6','7']),fld('Травмы и ограничения','inj')),
  backup(),h('h2',{},'Замеры'),
  h('div',{class:'card'},fld('Талия, см','waist',null,1),fld('Грудь, см','chest',null,1),fld('Бёдра, см','hips',null,1),fld('Бицепс, см','arm',null,1),
   h('p',{class:'mut'},lb?'Вес тела: '+(S.settings.units==='lb'?(lb.w*2.2046226218).toFixed(1):lb.w)+' '+(S.settings.units==='lb'?'lb':'кг')+' ('+fd(lb.date)+')'+(bmi?', индекс массы тела '+bmi:'')+'. Новый вес записывается во вкладке «Прогресс».':'Вес тела записывается во вкладке «Прогресс».')),
  h('p',{class:'mut'},'ИИ-тренер получает данные профиля и тренировок при отправке сообщения.'));
}
document.getElementById('home').onclick=()=>go('plans');
document.getElementById('av').onclick=()=>go('profile');
document.getElementById('settings').onclick=()=>{
 settingsOpen=!(tab==='profile'&&settingsOpen);
 tab='profile';libraryOpen=false;err='';render();window.scrollTo(0,0);
};
function openCalendar(date){
 historyMonth=new Date(date+'T12:00');
 historyMonth.setDate(1);
 historySelected=date;
 go('progress');
 document.querySelector('.history-day-details:not(.is-open)')?.scrollIntoView({block:'center'});
}
function weeklyGoal(){
 const goal=Number(S.settings.weeklyGoal||S.profile.days);
 return Number.isInteger(goal)&&goal>=1&&goal<=7?goal:3;
}
function commitPlans(changes){
 const before=S;
 S={...S,...changes};
 if(!save()){
  S=before;
  const modal=document.querySelector('.plan-dialog[open]');
  if(modal)modal.close();
  document.getElementById('storage-alert').scrollIntoView();
  return;
 }
 go('plans');
}

function planViews(){
 return dashboard({h,tr,journal:S,session:sess,today:today(),goal:weeklyGoal(),uid,thumb,formatDate:fd,
  start:startSess,openCalendar,signal:viewListeners.signal,commit:commitPlans,
  describe:(program,name)=>{
   const entry=planEntry(program,name);
   return [pairText(entry),...entry.sets.map(setText)].filter(Boolean).join(' · ');
  },
  resume:()=>go('log'),ask:w=>ask(planText(w)),
  showLibrary:()=>{libraryFilter='Все';go('plans',true)},
  edit:w=>{
   if(draft&&!confirm(tr('Заменить черновик плана?')))return;
   draft=structuredClone(w);
   go('plans');
  },
  remove:w=>{
   if(!confirm('Удалить тренировку «'+w.name+'» и её будущие даты? Записанные результаты останутся.'))return;
   const calendarPlans=updateUpcoming(S.settings.calendarPlans||{},S.logs,w.id,null,today());
   commitPlans({workouts:S.workouts.filter(x=>x!==w),settings:{...S.settings,calendarPlans}});
  }});
}
function freeWorkout(){
 return {name:'Свободная тренировка',ex:[]};
}
function logStart(){
 const recent=S.logs.slice(-3).reverse();
 return h('div',{},h('h2',{},'Записать тренировку'),
  h('div',{class:'row'},h('button',{class:'b p',onclick:()=>startSess(freeWorkout())},'Без плана'),
   h('button',{class:'b',onclick:()=>go('plans')},'К тренировкам')),
  S.workouts.length>0&&h('section',{},h('h2',{},'Мои тренировки'),
   S.workouts.map(w=>h('button',{class:'next-workout',onclick:()=>startSess(w)},h('strong',{},w.name),h('span',{},'Начать')))),
  recent.length>0&&h('section',{},h('h2',{},'Повторить тренировку'),
   recent.map(item=>h('button',{class:'next-workout',onclick:()=>repeatSession(item)},
    h('span',{},fd(item.date)),h('strong',{},item.name),h('span',{},'↻')))),
  !S.workouts.length&&planViews().shelf());
}

let viewListeners;
function enhanceSelects(root){
 const signal=viewListeners.signal;
 root.querySelectorAll('select:not([data-customized])').forEach((select,index)=>{
  select.dataset.customized='true';
  const wrap=document.createElement('div');wrap.className='select-wrap';
  select.parentNode.insertBefore(wrap,select);wrap.append(select);
  select.classList.add('native-select-source');
  const label=select.getAttribute('aria-label')||select.closest('label')?.childNodes[0]?.textContent?.trim()||'Выбрать значение';
  const trigger=document.createElement('button');trigger.type='button';trigger.className='select-trigger';trigger.setAttribute('aria-label',label);trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');
  const value=document.createElement('span');value.className='select-value';
  const chevron=document.createElement('span');chevron.className='select-chevron';chevron.setAttribute('aria-hidden','true');chevron.textContent='⌄';
  trigger.append(value,chevron);
  const popup=document.createElement('div');popup.className='select-popover';popup.hidden=true;popup.setAttribute('role','listbox');
  const options=()=>[...select.options].filter(o=>!o.disabled);
  let active= Math.max(0,options().findIndex(o=>o.value===select.value));
  const sync=()=>{const opt=select.options[select.selectedIndex];value.textContent=opt?.textContent||'';popup.querySelectorAll('[role=option]').forEach((b,i)=>{b.setAttribute('aria-selected',String(options()[i]===opt));b.classList.toggle('is-selected',options()[i]===opt)})};
  const close=(focus=false)=>{popup.hidden=true;popup.remove();trigger.setAttribute('aria-expanded','false');wrap.classList.remove('is-open');if(focus)trigger.focus()};
  const choose=i=>{const opts=options();if(!opts.length)return;active=(i+opts.length)%opts.length;select.value=opts[active].value;select.dispatchEvent(new Event('change',{bubbles:true}));sync();close(true)};
  options().forEach((opt,i)=>{const item=document.createElement('button');item.type='button';item.className='select-option';item.setAttribute('role','option');item.textContent=opt.textContent;item.addEventListener('click',()=>choose(i));popup.append(item)});
  const positionPopup=()=>{const r=trigger.getBoundingClientRect();const maxH=Math.min(320,Math.floor(window.innerHeight*.45));const below=window.innerHeight-r.bottom;const above=r.top;const placeAbove=below<Math.min(190,maxH)&&above>below;const available=Math.max(80,placeAbove?above-16:below-16);const height=Math.min(maxH,available);const top=placeAbove?Math.max(8,r.top-height-8):Math.min(window.innerHeight-height-8,r.bottom+8);const width=Math.min(r.width,window.innerWidth-16);const left=Math.max(8,Math.min(r.left,window.innerWidth-width-8));popup.style.top=top+'px';popup.style.left=left+'px';popup.style.width=width+'px';popup.style.maxHeight=height+'px'};
  const open=()=>{if(!options().length)return;document.body.append(popup);popup.hidden=false;positionPopup();trigger.setAttribute('aria-expanded','true');wrap.classList.add('is-open');active=Math.max(0,options().findIndex(o=>o.value===select.value));popup.querySelectorAll('.select-option')[active]?.scrollIntoView({block:'nearest'})};
  trigger.addEventListener('click',()=>popup.hidden?open():close());
  trigger.addEventListener('keydown',e=>{
   const opts=options();if(!opts.length)return;
   if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();if(popup.hidden)open();if(e.key==='Home')active=0;else if(e.key==='End')active=opts.length-1;else active=(active+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length;popup.querySelectorAll('.select-option').forEach((b,i)=>b.classList.toggle('is-active',i===active));popup.querySelectorAll('.select-option')[active]?.scrollIntoView({block:'nearest'})}
   else if(e.key==='Enter'||e.key===' '){e.preventDefault();if(popup.hidden)open();else choose(active)}
   else if(e.key==='Escape'&&!popup.hidden){e.preventDefault();close(true)}
   else if(e.key.length===1&&!e.ctrlKey&&!e.altKey){const q=e.key.toLocaleLowerCase();const i=opts.findIndex((o,n)=>n>active&&o.textContent.trim().toLocaleLowerCase().startsWith(q));const next=i<0?opts.findIndex(o=>o.textContent.trim().toLocaleLowerCase().startsWith(q)):i;if(next>=0){active=next;if(popup.hidden)open();popup.querySelectorAll('.select-option').forEach((b,n)=>b.classList.toggle('is-active',n===active))}}
  });
  select.addEventListener('change',sync);
  document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target)&&!popup.contains(e.target))close()},{signal});window.addEventListener('resize',()=>{if(!popup.hidden){positionPopup()}},{passive:true,signal});window.addEventListener('scroll',e=>{if(popup.hidden)return;if(popup.contains(e.target))return;if(!trigger.isConnected){close();return}positionPopup()},{passive:true,capture:true,signal});
  wrap.append(trigger,popup);sync();
 });
}
function render(){
 viewListeners?.abort();
 viewListeners=new AbortController();
 document.querySelectorAll('body>.select-popover').forEach(node=>node.remove());
 if(tab!=='progress'){
  historySelected='';
  progressPickerOpen=false;
 }
 document.querySelectorAll('.history-modal-backdrop,.history-day-details.is-open,.progress-exercise-overlay').forEach(node=>node.remove());
 document.documentElement.lang=S.settings.language||'ru';
 document.querySelector('#home span').textContent=tr('Журнал тренировок');
 document.title=tr('Журнал тренировок');
 const stop=document.getElementById('rs');if(stop)stop.title=tr('Стоп');
 for(const [id,key] of [['rest','Таймер отдыха'],['rs','Завершить отдых'],['rminus','Убрать 15 секунд'],['rplus','Добавить 15 секунд']]){
  document.getElementById(id)?.setAttribute('aria-label',tr(key));
 }
 const nav=document.getElementById('nav');
 const tabs=[['plans','Планы'],['log','Запись'],['progress','Прогресс'],['coach','Тренер'],['profile','Профиль']];
 nav.replaceChildren(...tabs.map(([key,label])=>h('button',{'aria-current':String(tab===key),onclick:()=>go(key)},
  icon(key),h('span',{},label))));
 for(const [id,key,label] of [['settings','settings','Настройки'],['av','profile','Профиль']]){
  const btn=document.getElementById(id);
  btn.title=tr(label);
  btn.setAttribute('aria-label',tr(label));
  btn.setAttribute('aria-current',String(tab==='profile'&&settingsOpen===(id==='settings')));
  btn.replaceChildren(icon(key,22));
 }
 const vv=document.getElementById('v');
 vv.className=fresh?'in':'';
 fresh=false;
 vv.replaceChildren({plans,log,progress,coach:coachV,profile:profileV}[tab]());enhanceSelects(vv);translateDomText(vv);
 if(tab==='log')persistSession();
 refreshClocks();
}
render();
observeTranslations();
initSupabase();
