import { equipment, loadBar, warmupSets, changePair, partnerOf, alternatives } from './training.js';
import { kilograms, setWeight } from './journal.js';

export function openWorkoutTools({ h, tr, units, entry, entries, plan, library, thumb, changed, signal }) {
  const config = equipment[units];
  const unit = units === 'lb' ? 'lb' : tr('кг');
  const show = n => n + ' ' + unit;
  const back = h('button',{class:'tool-close',hidden:true,type:'button','aria-label':'Назад',onclick:()=>menu()},'‹');
  const title = h('h2', {id:'tools-title'});
  const content = h('div', {class:'tool-content'});
  const dialog = h('dialog', {class:'workout-dialog','aria-labelledby':'tools-title'},
    h('div', {class:'tool-heading'}, back, h('div', {class:'grow'}, h('small', {}, entry.ex), title),
      h('button', {class:'tool-close', type:'button', 'aria-label':'Закрыть', onclick:()=>dialog.close()}, '×')),
    content);
  const close = () => dialog.close();
  dialog.onclose = () => {
    signal.removeEventListener('abort', close);
    dialog.remove();
  };
  signal.addEventListener('abort', close, {once:true});
  document.body.append(dialog);
  const apply = replacement => {
    close();
    changed(replacement);
  };
  const button = (text, onclick, cls='') => h('button', {type:'button', class:'b '+cls, onclick}, text);
  const help = text => h('p', {class:'tool-help'}, text);
  const page = (name, ...nodes) => {
    back.hidden = name === 'Инструменты';
    title.textContent = tr(name);
    content.replaceChildren(...nodes);
    dialog.scrollTop = 0;
  };
  const number = (text,value) => h('label',{},text,h('input',{value,type:'text',inputmode:'decimal'}));
  const amount = field => kilograms(field.querySelector('input').value,'kg');
  const working = () => entry.sets.filter(set=>!set.warmup);
  const nextSet = working().find(set=>!set.done) || working()[0];
  const timed = entry.sets.some(set=>set.seconds!=null);
  const target = () => number(tr('Общий вес')+', '+unit,nextSet ? setWeight(nextSet,units) : '');

  function plates() {
    const total = target();
    const bar = number(tr('Гриф')+', '+unit,config.bar);
    const enabled = new Set(config.plates);
    const options = h('div',{class:'tool-chips'});
    const result = h('div',{class:'tool-result','aria-live':'polite'});
    function calculate() {
      const value = amount(total);
      const load = loadBar(value,amount(bar),enabled);
      if (!load || !value || !bar.querySelector('input').value.trim()) {
        result.replaceChildren(help('Введи вес от массы грифа до 5000.'));
        return;
      }
      const parts = [...new Set(load.side)].map(weight => {
        const count = load.side.filter(w=>w===weight).length;
        return count+' × '+show(weight);
      });
      result.replaceChildren(
        h('strong',{},tr(load.exact?'Итого':'Ближайший меньший вес')+' · '+show(load.total)),
        h('small',{},'На каждую сторону'),
        h('div',{class:'plate-row'},parts.length?parts.map(p=>h('span',{},p)):tr('Без блинов')));
      if (nextSet && !nextSet.done && !nextSet.clock?.since) {
        const i = working().indexOf(nextSet)+1;
        result.append(button(tr('В подход')+' '+i+' · '+show(load.total),()=>{
          nextSet.input = String(load.total);
          nextSet.units = units;
          nextSet.w = kilograms(load.total,units);
          apply();
        },'p'));
      }
    }
    config.plates.forEach(w=>{
      const chip = button(String(w),()=>{
        if (enabled.has(w)) enabled.delete(w);
        else enabled.add(w);
        chip.setAttribute('aria-pressed',String(enabled.has(w)));
        calculate();
      });
      chip.setAttribute('aria-pressed','true');
      options.append(chip);
    });
    [total,bar].forEach(field=>field.addEventListener('input',calculate));
    page('Калькулятор блинов',h('div',{class:'tool-fields'},total,bar),
      help('Выбери доступные номиналы. Количество пар не ограничено.'),options,result);
    calculate();
  }

  function warmup() {
    const total = target();
    const minimum = number(tr('Минимальный вес')+', '+unit,
      library.find(item=>item.n===entry.ex)?.e==='Штанга'?config.bar:0);
    const step = number(tr('Шаг')+', '+unit,config.step);
    const output = h('div',{class:'tool-result','aria-live':'polite'});
    function calculate() {
      const sets = warmupSets(amount(total),amount(minimum),amount(step));
      if (!sets.length) {
        output.replaceChildren(help('Проверь рабочий вес, минимум и шаг.'));
        return;
      }
      output.replaceChildren(...sets.map(set=>h('strong',{},show(set.w)+' × '+set.r)));
      if (entry.sets.some(set=>set.done)) {
        output.append(help('Разминку можно добавить до первого выполненного подхода.'));
        return;
      }
      const replace = entry.sets.some(set=>set.warmup);
      const changeWeight = nextSet && kilograms(setWeight(nextSet,units),'kg') !== amount(total);
      if (changeWeight) output.append(help(tr('В подход')+' 1 · '+show(amount(total))));
      output.append(button(replace?'Заменить разминку':'Добавить разминку',()=>{
        const work = working();
        if (!work.length) work.push({w:kilograms(amount(total),units),r:''});
        if (changeWeight) {
          nextSet.input = String(amount(total));
          nextSet.units = units;
          nextSet.w = kilograms(nextSet.input,units);
        }
        entry.sets = [...sets.map(set=>({...set,w:kilograms(set.w,units)})),...work];
        apply();
      },'p'));
    }
    [total,minimum,step].forEach(field=>field.addEventListener('input',calculate));
    page('Разминка',help('Пример для рабочего веса. 40%, 60% и 80% с округлением. Разминка не влияет на рабочий объём и рекорды.'),
      total,h('div',{class:'tool-fields'},minimum,step),output);
    calculate();
  }

  function superset() {
    const current = partnerOf(entries,entry);
    const choices = entries.filter(other=>other!==entry && !partnerOf(entries,other));
    const pair = other => {
      changePair(entries,entry,other);
      apply();
    };
    page('Суперсет',help('Чередуй два упражнения. В режиме с таймером отдых начнётся после обоих подходов круга.'),
      ...(current?[button(tr('Разъединить')+' · '+tr(current.ex),()=>pair(null))]:[]),
      ...choices.map(other=>button(other.ex,()=>pair(other),'tool-choice')),
      ...(!choices.length&&!current?[help('Сначала добавь ещё одно упражнение без пары.')]:[]));
  }

  function replace() {
    if (entry.sets.some(set=>set.done || set.clock?.since!=null)) {
      page('Замена',help('Чтобы сохранить выполненные подходы, добавь другое упражнение отдельной карточкой.'));
      return;
    }
    const used = entries.map(item=>item.ex);
    const similar = alternatives(library,entry.ex,used);
    const input = h('input',{placeholder:'Поиск упражнений','aria-label':'Поиск упражнений'});
    const results = h('div',{class:'tool-results'});
    const normalize = text=>text.toLowerCase().replaceAll('ё','е');
    function fill() {
      const query = normalize(input.value.trim());
      const matches = query ? library.filter(item=>!used.includes(item.n) &&
        normalize(item.n+' '+tr(item.n)+' '+tr(item.e)).includes(query)) : similar;
      results.replaceChildren(...matches.map(item=>h('button',{type:'button',class:'tool-option',onclick:()=>{
        if (!confirm(tr('Заменить упражнение? Подходы и заметка исходного упражнения не переносятся.')+'\n'+tr(entry.ex)+' → '+tr(item.n)))return;
        const partner = partnerOf(entries,entry);
        if (partner) partner.partner = item.n;
        const old = entry.ex;
        entry.ex = item.n;
        apply(old);
      }},thumb(item.n,1),h('span',{},item.n,h('small',{},tr(item.g)+' · '+tr(item.e))))));
      if (!matches.length) results.append(help('Ничего не найдено'));
    }
    input.addEventListener('input',fill);
    page('Замена',help(plan?'Замена в этом плане':'Замена только в этой тренировке. План останется прежним.'),input,results);
    fill();
  }

  function mode() {
    const locked = entry.sets.some(set=>set.done||set.clock?.since!=null);
    page('Формат подходов',help('Время указывается в секундах. Дополнительный вес можно оставить пустым.'),
      ...(locked?[help('Заверши секундомер и сними отметки перед сменой формата.')]:
      [button(timed?'Перейти к повторам':'Перейти на время',()=>{
        if (entry.sets.some(set=>set.r||set.seconds||set.warmup) &&
            !confirm(tr('Сбросить повторы, время и разминку? Рабочие веса останутся.')))return;
        entry.sets=working().map(({w,input,units})=>({w,input,units,...(timed?{r:''}:{seconds:''})}));
        if(!entry.sets.length)entry.sets.push(timed?{r:''}:{seconds:''});
        apply();
      },'p')]));
  }

  const actions = [['Суперсет',superset],['Замена',replace]];
  if (!plan) {
    actions.unshift(['Калькулятор блинов',plates]);
    if (!timed) actions.splice(1,0,['Разминка',warmup]);
    actions.push(['Формат подходов',mode]);
  }
  function menu(){ page('Инструменты',...actions.map(([label,action])=>button(label,action,'tool-choice'))); }
  menu();
  dialog.showModal();
}

export const toolLabels = {
  "Инструменты": ["Tools", "Werkzeuge", "工具", "ツール", "Outils", "टूल", "Herramientas"],
  "Калькулятор блинов": ["Plate calculator", "Scheibenrechner", "杠铃片计算器", "プレート計算", "Calcul des disques", "प्लेट कैलकुलेटर", "Calculadora de discos"],
  "Разминка": ["Warm-up", "Aufwärmen", "热身", "ウォームアップ", "Échauffement", "वार्म-अप", "Calentamiento"],
  "Суперсет": ["Superset", "Supersatz", "超级组", "スーパーセット", "Superset", "सुपरसेट", "Superserie"],
  "Замена": ["Swap exercise", "Übung ersetzen", "替换动作", "種目を変更", "Remplacer", "बदलें", "Sustituir"],
  "Формат подходов": ["Set type", "Satztyp", "组类型", "セットの種類", "Type de série", "सेट का प्रकार", "Tipo de serie"],
  "Общий вес": ["Total weight", "Gesamtgewicht", "总重量", "合計重量", "Poids total", "कुल वज़न", "Peso total"],
  "Гриф": ["Bar", "Stange", "杠铃杆", "バー", "Barre", "बार", "Barra"],
  "Ближайший меньший вес": ["Nearest lower weight", "Nächstes niedrigeres Gewicht", "最接近的较低重量", "最も近い軽い重量", "Poids inférieur le plus proche", "सबसे नज़दीकी कम वज़न", "Peso inferior más cercano"],
  "На каждую сторону": ["Each side", "Je Seite", "每侧", "片側ごと", "De chaque côté", "हर तरफ", "Por lado"],
  "Без блинов": ["Bar only", "Nur Stange", "仅杠铃杆", "バーのみ", "Barre seule", "सिर्फ़ बार", "Solo barra"],
  "Итого": ["Total", "Gesamt", "合计", "合計", "Total", "कुल", "Total"],
  "В подход": ["Apply to set", "Für Satz", "应用到第", "セットに適用", "Appliquer à la série", "सेट में लगाएँ", "Aplicar a la serie"],
  "Минимальный вес": ["Minimum weight", "Mindestgewicht", "最低重量", "最低重量", "Poids minimum", "न्यूनतम वज़न", "Peso mínimo"],
  "Шаг": ["Increment", "Schritt", "增量", "刻み", "Incrément", "अंतर", "Incremento"],
  "Добавить разминку": ["Add warm-up", "Aufwärmsätze hinzufügen", "添加热身", "ウォームアップを追加", "Ajouter l’échauffement", "वार्म-अप जोड़ें", "Añadir calentamiento"],
  "Заменить разминку": ["Replace warm-up", "Aufwärmsätze ersetzen", "替换热身", "ウォームアップを変更", "Remplacer l’échauffement", "वार्म-अप बदलें", "Reemplazar calentamiento"],
  "Рабочие подходы": ["Working sets", "Arbeitssätze", "正式组", "メインセット", "Séries de travail", "वर्किंग सेट", "Series efectivas"],
  "Разъединить": ["Unlink", "Trennen", "取消配对", "解除", "Dissocier", "अलग करें", "Separar"],
  "Далее": ["Next", "Weiter", "下一项", "次へ", "Suivant", "आगे", "Siguiente"],
  "Поиск упражнений": ["Search exercises", "Übungen suchen", "搜索动作", "種目を検索", "Rechercher un exercice", "व्यायाम खोजें", "Buscar ejercicios"],
  "Перейти к повторам": ["Use reps", "Wiederholungen", "按次数", "回数で記録", "Utiliser les répétitions", "दोहराव गिनें", "Usar repeticiones"],
  "Перейти на время": ["Use duration", "Zeit messen", "按时间", "時間で記録", "Utiliser la durée", "समय गिनें", "Usar duración"],
  "Секундомер": ["Stopwatch", "Stoppuhr", "秒表", "ストップウォッチ", "Chronomètre", "स्टॉपवॉच", "Cronómetro"],
  "Секунды": ["Seconds", "Sekunden", "秒", "秒", "Secondes", "सेकंड", "Segundos"],
  "Секунды, подход": ["Seconds, set", "Sekunden, Satz", "秒，组", "秒、セット", "Secondes, série", "सेकंड, सेट", "Segundos, serie"],
  "На время": ["Duration", "Dauer", "时长", "時間", "Durée", "समय", "Duración"],
  "Личный рекорд": ["Personal best", "Persönlicher Rekord", "个人纪录", "自己ベスト", "Record personnel", "व्यक्तिगत रिकॉर्ड", "Récord personal"],
  "Выше прошлого рекорда": ["Above previous best", "Über dem bisherigen Rekord", "超过上次纪录", "前回の記録を更新", "Au-dessus du record", "पिछले रिकॉर्ड से ऊपर", "Supera el récord anterior"],
  "Лучшее время": ["Longest hold", "Längste Dauer", "最长时间", "最長時間", "Meilleure durée", "सबसे लंबा समय", "Mayor duración"],
  "Вес в лучшем подходе": ["Weight in best set", "Gewicht im besten Satz", "最佳组重量", "最長セットの重量", "Charge de la meilleure série", "सर्वश्रेष्ठ सेट का वज़न", "Peso en la mejor serie"],
  "Всего времени": ["Total duration", "Gesamtdauer", "总时间", "合計時間", "Durée totale", "कुल समय", "Duración total"],
  "Лучший подход, секунды": ["Best set in seconds", "Bester Satz in Sekunden", "最佳组（秒）", "最長セット（秒）", "Meilleure série en secondes", "सर्वश्रेष्ठ सेट सेकंड में", "Mejor serie en segundos"],
  "Сбросить": ["Reset", "Zurücksetzen", "重置", "リセット", "Réinitialiser", "रीसेट", "Restablecer"],
  "повт.": ["reps", "Wdh.", "次", "回", "rép.", "बार", "rep."],
  "Введи вес от массы грифа до 5000.": ["Enter a total between the bar weight and 5000.", "Gesamtgewicht zwischen Stangengewicht und 5000 eingeben.", "请输入杠铃杆重量到5000之间的总重量。", "バーの重量から5000までの値を入力してください。", "Saisis un poids entre celui de la barre et 5000.", "बार के वज़न से 5000 तक दर्ज करें।", "Indica un peso entre la barra y 5000."],
  "Выбери доступные номиналы. Количество пар не ограничено.": ["Choose plate sizes. Assumes unlimited pairs.", "Scheiben wählen. Unbegrenzte Paare angenommen.", "选择可用重量，默认每种有无限对。", "プレートを選択。枚数に制限はありません。", "Choisis les disques disponibles. Paires illimitées.", "उपलब्ध प्लेट चुनें। जोड़ियों की सीमा नहीं है।", "Elige los discos disponibles. Pares ilimitados."],
  "Проверь рабочий вес, минимум и шаг.": ["Check weight, minimum and increment.", "Gewicht, Minimum und Schritt prüfen.", "检查重量、最低值和增量。", "重量、最低重量と刻みを確認。", "Vérifie le poids, le minimum et le pas.", "वज़न, न्यूनतम और अंतर जाँचें।", "Revisa el peso, mínimo e incremento."],
  "Разминку можно добавить до первого выполненного подхода.": ["Add warm-ups before checking off sets.", "Vor dem ersten abgehakten Satz hinzufügen.", "请在完成第一组之前添加热身。", "最初のセット完了前に追加してください。", "Ajoute l’échauffement avant de cocher une série.", "पहले सेट से पहले वार्म-अप जोड़ें।", "Añade el calentamiento antes de marcar series."],
  "Пример для рабочего веса. 40%, 60% и 80% с округлением. Разминка не влияет на рабочий объём и рекорды.": ["Rounded 40%, 60% and 80% of working weight. Excluded from volume and records.", "Gerundet 40%, 60% und 80% des Arbeitsgewichts. Zählt nicht für Volumen und Rekorde.", "取工作重量的40%、60%、80%并取整。不计入训练量和纪录。", "使用重量の40%、60%、80%を丸めます。総負荷量と記録には含みません。", "40 %, 60 % et 80 % de la charge, arrondis. Hors volume et records.", "कार्य वज़न के 40%, 60% और 80% निकटतम स्तर पर। वॉल्यूम और रिकॉर्ड में शामिल नहीं।", "40%, 60% y 80% del peso de trabajo, redondeados. No cuentan para volumen ni récords."],
  "Чередуй два упражнения. В режиме с таймером отдых начнётся после обоих подходов круга.": ["Alternate exercises. In timed workouts, rest starts after both sets of a round.", "Abwechseln. Mit Timer beginnt die Pause nach beiden Sätzen einer Runde.", "交替练习。计时模式下完成一轮的两组后开始休息。", "交互に行い、タイマーモードでは両方のセット後に休憩します。", "Alterne les exercices. Avec le chrono, le repos suit les deux séries du tour.", "बारी-बारी से करें। टाइमर में दोनों सेट के बाद आराम शुरू होगा।", "Alterna ejercicios. Con cronómetro el descanso empieza tras ambas series."],
  "Сначала добавь ещё одно упражнение без пары.": ["Add another unpaired exercise first.", "Weitere freie Übung hinzufügen.", "请先添加另一个未配对的动作。", "ペアのない種目を追加してください。", "Ajoute un autre exercice libre.", "पहले एक और अलग व्यायाम जोड़ें।", "Añade otro ejercicio sin pareja."],
  "Замена в этом плане": ["Replace in this plan", "In diesem Plan ersetzen", "替换此计划中的动作", "このプランで変更", "Remplacer dans ce plan", "इस योजना में बदलें", "Sustituir en este plan"],
  "Замена только в этой тренировке. План останется прежним.": ["Only this workout changes. The plan stays the same.", "Nur für dieses Training. Der Plan bleibt gleich.", "仅替换本次训练，计划不变。", "今回のトレーニングのみ変更します。", "Uniquement cette séance. Le plan reste inchangé.", "सिर्फ़ यह वर्कआउट बदलेगा। योजना वही रहेगी।", "Solo cambia esta sesión. Se conserva el plan."],
  "Заменить упражнение? Подходы и заметка исходного упражнения не переносятся.": ["Replace exercise? Current sets and note will be removed.", "Übung ersetzen? Bisherige Sätze und Notiz werden entfernt.", "替换动作？原有组和笔记将删除。", "種目を変更しますか？セットとメモは引き継がれません。", "Remplacer cet exercice ? Les séries et la note seront supprimées.", "व्यायाम बदलें? पुराने सेट और नोट हटेंगे।", "¿Sustituir el ejercicio? Se perderán las series y la nota actuales."],
  "Чтобы сохранить выполненные подходы, добавь другое упражнение отдельной карточкой.": ["Add a separate exercise to keep completed sets.", "Neue Übung separat hinzufügen, um Sätze zu behalten.", "请另添加动作以保留已完成组。", "完了したセットを残すには別の種目を追加してください。", "Ajoute un exercice séparé pour garder les séries terminées.", "पूरे सेट रखने के लिए अलग व्यायाम जोड़ें।", "Añade otro ejercicio para conservar las series completadas."],
  "Время указывается в секундах. Дополнительный вес можно оставить пустым.": ["Enter seconds. Extra weight is optional.", "Zeit in Sekunden. Zusatzgewicht optional.", "输入秒数。可选额外重量。", "秒数を入力。追加重量は任意です。", "Durée en secondes. Charge facultative.", "सेकंड दर्ज करें। अतिरिक्त वज़न वैकल्पिक है।", "Tiempo en segundos. Peso adicional opcional."],
  "Заверши секундомер и сними отметки перед сменой формата.": ["Stop the stopwatch and uncheck sets first.", "Stoppuhr stoppen und Häkchen entfernen.", "请先停止秒表并取消勾选。", "ストップウォッチを止めてチェックを外してください。", "Arrête le chrono et décoche les séries.", "स्टॉपवॉच रोकें और निशान हटाएँ।", "Detén el cronómetro y desmarca las series."],
  "Сбросить повторы, время и разминку? Рабочие веса останутся.": ["Clear reps, duration and warm-up? Working weights will stay.", "Wiederholungen, Zeit und Aufwärmsätze löschen? Arbeitsgewichte bleiben.", "清除次数、时间和热身？保留工作重量。", "回数、時間、ウォームアップを消去しますか？重量は残ります。", "Effacer répétitions, durée et échauffement ? Les charges restent.", "दोहराव, समय और वार्म-अप हटाएँ? वज़न रहेगा।", "¿Borrar repeticiones, tiempo y calentamiento? Se conservan los pesos."]
};
