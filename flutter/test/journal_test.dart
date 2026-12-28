import 'package:flutter_test/flutter_test.dart';
import 'package:training_native/journal.dart';

void main() {
  test('journal round trip preserves both completed workouts and draft', () {
    final completed = Workout('Силовая', DateTime(2026, 12, 27), [
      const TrainingSet('Тяга', 72.5, 5),
      const TrainingSet('Приседания', 55, 8),
    ]);
    final draft = Workout('Тренировка', DateTime(2026, 12, 28), [
      const TrainingSet('Подтягивания', 0, 6),
    ]);
    final decoded = Journal.decode(
      Journal(workouts: [completed], draft: draft).encode(),
    );
    expect(decoded.workouts.single.name, 'Силовая');
    expect(decoded.workouts.single.volume, 802.5);
    expect(decoded.draft!.sets.single.description, '0 кг × 6');
    expect(decoded.draft!.date, draft.date);
  });

  test('a new journal is empty', () {
    final journal = Journal.decode(null);
    expect(journal.workouts, isEmpty);
    expect(journal.draft, isNull);
  });
}
