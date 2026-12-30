import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:training_native/journal.dart';
import 'package:training_native/main.dart';

void main() {
  testWidgets('history combines search and calendar filters', (tester) async {
    final now = DateTime.now();
    final journal = Journal(
      workouts: [
        Workout('Грудь', now, [const TrainingSet('Жим лёжа', 42.5, 8)]),
        Workout('Спина', DateTime(now.year, now.month, now.day - 10), [
          const TrainingSet('Тяга', 50, 5),
        ]),
      ],
    );
    await tester.pumpWidget(
      TrainingApp(load: () async => journal, save: (_) async {}),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('История'));
    await tester.pumpAndSettle();
    expect(find.text('Грудь'), findsOneWidget);
    expect(find.text('Спина'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '  ГРУДЬ лежа  ');
    await tester.pumpAndSettle();
    expect(find.text('Грудь'), findsOneWidget);
    expect(find.text('Спина'), findsNothing);
    await tester.tap(find.byTooltip('Очистить поиск'));
    await tester.pumpAndSettle();
    expect(find.text('Спина'), findsOneWidget);
    await tester.tap(find.text('7 дней'));
    await tester.pumpAndSettle();
    expect(find.text('Спина'), findsNothing);
    await tester.enterText(find.byType(TextField), 'тяга');
    await tester.pumpAndSettle();
    expect(
      find.text('По этому запросу и периоду тренировок нет.'),
      findsOneWidget,
    );
    await tester.tap(find.text('30 дней'));
    await tester.pumpAndSettle();
    expect(find.text('Спина'), findsOneWidget);
  });

  testWidgets('records a workout and displays its progress', (tester) async {
    var stored = Journal();
    await tester.pumpWidget(
      TrainingApp(
        load: () async => stored,
        save: (next) async {
          stored = next;
        },
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Начать тренировку'));
    await tester.pumpAndSettle();
    expect(stored.draft, isNotNull);

    await tester.tap(find.text('Добавить подход'));
    await tester.pumpAndSettle();
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Жим лёжа');
    await tester.enterText(fields.at(1), '42,5');
    await tester.enterText(fields.at(2), '8');
    await tester.tap(find.text('Добавить'));
    await tester.pumpAndSettle();
    expect(stored.draft!.sets.single.volume, 340);
    expect(find.text('42,5 кг × 8'), findsOneWidget);

    await tester.tap(find.text('Завершить и сохранить'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Грудь');
    await tester.tap(find.text('Сохранить'));
    await tester.pumpAndSettle();
    expect(stored.draft, isNull);
    expect(stored.workouts.single.name, 'Грудь');
    expect(find.text('История тренировок'), findsOneWidget);

    await tester.tap(find.text('Прогресс'));
    await tester.pumpAndSettle();
    expect(find.text('340 кг'), findsOneWidget);
    expect(find.text('42,5 кг'), findsOneWidget);
  });
}
