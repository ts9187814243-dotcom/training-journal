import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app_updates.dart';
import 'journal.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final store = JournalStore(SharedPreferencesAsync());
  runApp(TrainingApp(load: store.load, save: store.save));
}

const orange = Color(0xffff723a);
const background = Color(0xff101113);
const surface = Color(0xff1b1c20);

class TrainingApp extends StatelessWidget {
  const TrainingApp({super.key, required this.load, required this.save});

  final Future<Journal> Function() load;
  final Future<void> Function(Journal) save;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'Журнал тренировок',
      locale: const Locale('ru'),
      supportedLocales: const [Locale('ru')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        brightness: Brightness.dark,
        colorScheme: const ColorScheme.dark(
          primary: orange,
          surface: surface,
          onPrimary: Color(0xff24130c),
        ),
        scaffoldBackgroundColor: background,
        appBarTheme: const AppBarTheme(
          backgroundColor: background,
          surfaceTintColor: Colors.transparent,
        ),
        inputDecorationTheme: const InputDecorationTheme(
          border: OutlineInputBorder(),
        ),
      ),
      home: JournalScreen(load: load, save: save),
    );
  }
}

class JournalScreen extends StatefulWidget {
  const JournalScreen({super.key, required this.load, required this.save});

  final Future<Journal> Function() load;
  final Future<void> Function(Journal) save;

  @override
  State<JournalScreen> createState() => _JournalScreenState();
}

class _JournalScreenState extends State<JournalScreen>
    with WidgetsBindingObserver {
  Journal? journal;
  bool loadingFailed = false;
  bool saving = false;
  int tab = 0;
  final historySearch = TextEditingController();
  int? historyDays;
  bool checkingUpdate = false;
  DateTime? checkedAt;
  int? offeredVersion;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
    if (AppUpdates.supported) {
      WidgetsBinding.instance.addPostFrameCallback((_) => checkForUpdate());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    historySearch.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (AppUpdates.supported && state == AppLifecycleState.resumed) {
      checkForUpdate();
    }
  }

  Future<void> checkForUpdate() async {
    final now = DateTime.now();
    if (!mounted ||
        checkingUpdate ||
        (checkedAt != null &&
            now.difference(checkedAt!) < const Duration(minutes: 1))) {
      return;
    }
    checkingUpdate = true;
    checkedAt = now;
    try {
      final release = await AppUpdates.check();
      if (!mounted ||
          release == null ||
          offeredVersion == release.code ||
          WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
        return;
      }
      offeredVersion = release.code;
      final install = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Доступно обновление'),
          content: Text('Training Flutter ${release.name} готов к установке.'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Позже'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Скачать и обновить'),
            ),
          ],
        ),
      );
      if (install != true || !mounted) return;
      try {
        await AppUpdates.install();
      } on PlatformException {
        if (mounted) {
          offeredVersion = null;
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text(
                'Не удалось открыть обновление. Попробуй снова при следующем запуске.',
              ),
            ),
          );
        }
      }
    } catch (_) {
      // The local journal remains available if the release server cannot be reached.
    } finally {
      checkingUpdate = false;
    }
  }

  Future<void> load() async {
    setState(() => loadingFailed = false);
    try {
      final loaded = await widget.load();
      if (mounted) setState(() => journal = loaded);
    } catch (_) {
      if (mounted) setState(() => loadingFailed = true);
    }
  }

  Future<void> save(Journal next, {int? destination}) async {
    if (saving) return;
    setState(() => saving = true);
    try {
      await widget.save(next);
      if (!mounted) return;
      setState(() {
        journal = next;
        if (destination != null) tab = destination;
      });
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Не удалось сохранить. Проверь свободное место и повтори.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  void startWorkout() {
    final state = journal!;
    if (state.draft != null) {
      setState(() => tab = 1);
      return;
    }
    save(
      Journal(
        workouts: state.workouts,
        draft: Workout('Тренировка', DateTime.now(), []),
      ),
      destination: 1,
    );
  }

  Future<void> addSet() async {
    final state = journal!;
    final draft = state.draft!;
    final set = await showDialog<TrainingSet>(
      context: context,
      builder: (context) => SetDialog(previous: draft.sets.lastOrNull),
    );
    if (set == null || !mounted || journal?.draft != draft) return;
    await save(
      Journal(
        workouts: state.workouts,
        draft: Workout(draft.name, draft.date, [...draft.sets, set]),
      ),
    );
  }

  Future<void> finishWorkout() async {
    final state = journal!;
    final draft = state.draft!;
    final name = await showDialog<String>(
      context: context,
      builder: (context) => WorkoutNameDialog(name: draft.name),
    );
    if (name == null || !mounted || journal?.draft != draft) return;
    await save(
      Journal(
        workouts: [Workout(name, draft.date, draft.sets), ...state.workouts],
      ),
      destination: 2,
    );
  }

  String dateLabel(DateTime date) =>
      MaterialLocalizations.of(context).formatMediumDate(date.toLocal());

  Widget page(List<Widget> children) => ListView(
    padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
    children: [
      Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 700),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: children,
          ),
        ),
      ),
    ],
  );

  Widget home(Journal state) {
    final now = DateTime.now();
    final monday = DateTime(now.year, now.month, now.day - (now.weekday - 1));
    final week = state.workouts
        .where((workout) => !workout.date.toLocal().isBefore(monday))
        .length;
    final heading = Theme.of(context).textTheme.headlineSmall;
    return page([
      ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: Stack(
          children: [
            const Positioned.fill(
              child: Image(
                image: AssetImage('assets/hero.webp'),
                fit: BoxFit.cover,
                alignment: Alignment.centerRight,
              ),
            ),
            Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: [
                      Colors.black.withValues(alpha: .9),
                      Colors.black.withValues(alpha: .35),
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    dateLabel(now),
                    style: const TextStyle(color: Colors.white70),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'Готов к тренировке?',
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 18),
                  FilledButton.icon(
                    onPressed: saving ? null : startWorkout,
                    icon: const Icon(Icons.play_arrow),
                    label: Text(
                      state.draft == null
                          ? 'Начать тренировку'
                          : 'Продолжить тренировку',
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 16),
      Card(
        child: ListTile(
          leading: const Icon(Icons.calendar_today_outlined, color: orange),
          title: const Text('Тренировки на этой неделе'),
          trailing: Text('$week', style: heading),
        ),
      ),
      if (state.workouts.isNotEmpty) ...[
        const SizedBox(height: 16),
        Text('Последняя тренировка', style: heading),
        workoutCard(state.workouts.first),
      ],
    ]);
  }

  Widget record(Journal state) {
    final draft = state.draft;
    if (draft == null) {
      return page([
        const Text('Начни тренировку, чтобы записать упражнения и подходы.'),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: saving ? null : startWorkout,
          child: const Text('Начать тренировку'),
        ),
      ]);
    }
    return page([
      Text(
        'Текущая тренировка',
        style: Theme.of(context).textTheme.headlineSmall,
      ),
      Text(dateLabel(draft.date)),
      const SizedBox(height: 12),
      if (draft.sets.isEmpty) const Text('Добавь первый подход.'),
      for (var index = 0; index < draft.sets.length; index++)
        Card(
          child: ListTile(
            title: Text(draft.sets[index].exercise),
            subtitle: Text(draft.sets[index].description),
            trailing: IconButton(
              tooltip: 'Удалить подход',
              icon: const Icon(Icons.close),
              onPressed: saving
                  ? null
                  : () {
                      final sets = [...draft.sets]..removeAt(index);
                      save(
                        Journal(
                          workouts: state.workouts,
                          draft: Workout(draft.name, draft.date, sets),
                        ),
                      );
                    },
            ),
          ),
        ),
      const SizedBox(height: 12),
      OutlinedButton.icon(
        onPressed: saving ? null : addSet,
        icon: const Icon(Icons.add),
        label: const Text('Добавить подход'),
      ),
      const SizedBox(height: 8),
      FilledButton(
        onPressed: saving || draft.sets.isEmpty ? null : finishWorkout,
        child: const Text('Завершить и сохранить'),
      ),
    ]);
  }

  Widget workoutCard(Workout workout) => Card(
    key: ObjectKey(workout),
    child: ExpansionTile(
      leading: const Icon(Icons.fitness_center, color: orange),
      title: Text(workout.name),
      subtitle: Text(
        '${dateLabel(workout.date)} · Подходы: ${workout.sets.length}',
      ),
      children: [
        for (final set in workout.sets)
          ListTile(
            dense: true,
            title: Text(set.exercise),
            trailing: Text(set.description),
          ),
      ],
    ),
  );

  Widget history(Journal state) {
    String normalize(String text) => text.toLowerCase().replaceAll('ё', 'е');
    final terms = normalize(
      historySearch.text.trim(),
    ).split(RegExp(r'\s+')).where((term) => term.isNotEmpty).toList();
    final days = historyDays;
    final now = DateTime.now();
    // Include today and count calendar dates even across a clock change.
    final since = days == null
        ? null
        : DateTime(now.year, now.month, now.day - days + 1);
    final matches = state.workouts.where((workout) {
      if (since != null && workout.date.isBefore(since)) return false;
      if (terms.isEmpty) return true;
      final text = normalize(
        [workout.name, ...workout.sets.map((set) => set.exercise)].join(' '),
      );
      return terms.every(text.contains);
    }).toList();

    return page([
      Text(
        'История тренировок',
        style: Theme.of(context).textTheme.headlineSmall,
      ),
      const SizedBox(height: 12),
      if (state.workouts.isEmpty)
        const Text('Здесь появятся завершённые тренировки.')
      else ...[
        TextField(
          controller: historySearch,
          onChanged: (_) => setState(() {}),
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            labelText: 'Название или упражнение',
            prefixIcon: const Icon(Icons.search),
            suffixIcon: historySearch.text.isEmpty
                ? null
                : IconButton(
                    tooltip: 'Очистить поиск',
                    icon: const Icon(Icons.clear),
                    onPressed: () => setState(historySearch.clear),
                  ),
          ),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 4,
          children: [
            for (final (period, caption) in [
              (null, 'Всё время'),
              (7, '7 дней'),
              (30, '30 дней'),
            ])
              ChoiceChip(
                label: Text(caption),
                selected: days == period,
                onSelected: (_) => setState(() => historyDays = period),
              ),
          ],
        ),
        const SizedBox(height: 8),
        if (matches.isEmpty)
          const Text('По этому запросу и периоду тренировок нет.'),
        for (final workout in matches) workoutCard(workout),
      ],
    ]);
  }

  Widget progress(Journal state) {
    final sets = state.workouts.expand((workout) => workout.sets);
    final volume = state.workouts.fold<double>(
      0,
      (total, workout) => total + workout.volume,
    );
    final bestWeights = <String, double>{};
    for (final set in sets) {
      final previous = bestWeights[set.exercise];
      if (previous == null || set.weight > previous) {
        bestWeights[set.exercise] = set.weight;
      }
    }
    final heading = Theme.of(context).textTheme.headlineSmall;
    return page([
      Text('Прогресс', style: heading),
      const SizedBox(height: 12),
      Card(
        child: ListTile(
          title: const Text('Завершённые тренировки'),
          trailing: Text('${state.workouts.length}'),
        ),
      ),
      Card(
        child: ListTile(
          title: const Text('Общий объём'),
          trailing: Text('${formatWeight(volume)} кг'),
        ),
      ),
      if (bestWeights.isNotEmpty) ...[
        const SizedBox(height: 16),
        Text('Максимальный вес', style: heading),
        for (final record in bestWeights.entries)
          Card(
            child: ListTile(
              title: Text(record.key),
              trailing: Text('${formatWeight(record.value)} кг'),
            ),
          ),
      ],
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final state = journal;
    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(7),
              child: Image.asset('assets/icon.png', width: 28, height: 28),
            ),
            const SizedBox(width: 10),
            const Flexible(
              child: Text('Журнал тренировок', overflow: TextOverflow.ellipsis),
            ),
          ],
        ),
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: state == null
            ? Center(
                child: loadingFailed
                    ? Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Text('Не удалось открыть журнал.'),
                          TextButton(
                            onPressed: load,
                            child: const Text('Повторить'),
                          ),
                        ],
                      )
                    : const CircularProgressIndicator(),
              )
            : switch (tab) {
                1 => record(state),
                2 => history(state),
                3 => progress(state),
                _ => home(state),
              },
      ),
      bottomNavigationBar: state == null
          ? null
          : NavigationBar(
              selectedIndex: tab,
              onDestinationSelected: (index) => setState(() => tab = index),
              destinations: const [
                NavigationDestination(
                  icon: Icon(Icons.home_outlined),
                  label: 'Главная',
                ),
                NavigationDestination(
                  icon: Icon(Icons.edit_note),
                  label: 'Запись',
                ),
                NavigationDestination(
                  icon: Icon(Icons.history),
                  label: 'История',
                ),
                NavigationDestination(
                  icon: Icon(Icons.show_chart),
                  label: 'Прогресс',
                ),
              ],
            ),
    );
  }
}

class SetDialog extends StatefulWidget {
  const SetDialog({super.key, this.previous});
  final TrainingSet? previous;

  @override
  State<SetDialog> createState() => _SetDialogState();
}

class _SetDialogState extends State<SetDialog> {
  final form = GlobalKey<FormState>();
  late final TextEditingController exercise;
  late final TextEditingController weight;
  late final TextEditingController reps;

  @override
  void initState() {
    super.initState();
    final previous = widget.previous;
    exercise = TextEditingController(text: previous?.exercise ?? '');
    weight = TextEditingController(
      text: previous == null ? '0' : formatWeight(previous.weight),
    );
    reps = TextEditingController(text: previous?.reps.toString() ?? '');
  }

  @override
  void dispose() {
    exercise.dispose();
    weight.dispose();
    reps.dispose();
    super.dispose();
  }

  double? readWeight() =>
      double.tryParse(weight.text.trim().replaceAll(',', '.'));

  void submit() {
    if (form.currentState!.validate()) {
      Navigator.pop(
        context,
        TrainingSet(
          exercise.text.trim(),
          readWeight()!,
          int.parse(reps.text.trim()),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Добавить подход'),
    scrollable: true,
    content: Form(
      key: form,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextFormField(
            controller: exercise,
            autofocus: true,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Упражнение'),
            validator: (text) => text!.trim().isEmpty ? 'Введи название' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: weight,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: const InputDecoration(labelText: 'Вес, кг'),
            validator: (_) {
              final value = readWeight();
              return value == null ||
                      !value.isFinite ||
                      value < 0 ||
                      value > 10000
                  ? 'Введи вес от 0 до 10 000'
                  : null;
            },
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: reps,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Повторения'),
            onFieldSubmitted: (_) => submit(),
            validator: (text) {
              final value = int.tryParse(text!.trim());
              return value == null || value < 1 || value > 10000
                  ? 'Введи от 1 до 10 000'
                  : null;
            },
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Отмена'),
      ),
      FilledButton(onPressed: submit, child: const Text('Добавить')),
    ],
  );
}

class WorkoutNameDialog extends StatefulWidget {
  const WorkoutNameDialog({super.key, required this.name});

  final String name;

  @override
  State<WorkoutNameDialog> createState() => _WorkoutNameDialogState();
}

class _WorkoutNameDialogState extends State<WorkoutNameDialog> {
  late final controller = TextEditingController(text: widget.name);

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  void submit() => Navigator.pop(
    context,
    controller.text.trim().isEmpty ? widget.name : controller.text.trim(),
  );

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Сохранить тренировку'),
    content: TextField(
      controller: controller,
      autofocus: true,
      maxLength: 80,
      decoration: const InputDecoration(labelText: 'Название'),
      onSubmitted: (_) => submit(),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Отмена'),
      ),
      FilledButton(onPressed: submit, child: const Text('Сохранить')),
    ],
  );
}
