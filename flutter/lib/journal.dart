import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

class TrainingSet {
  const TrainingSet(this.exercise, this.weight, this.reps);

  final String exercise;
  final double weight;
  final int reps;

  double get volume => weight * reps;
  String get description => '${formatWeight(weight)} кг × $reps';

  Map<String, Object> toJson() => {
    'exercise': exercise,
    'weight': weight,
    'reps': reps,
  };

  factory TrainingSet.fromJson(Map<String, dynamic> json) => TrainingSet(
    json['exercise'] as String,
    (json['weight'] as num).toDouble(),
    json['reps'] as int,
  );
}

String formatWeight(double weight) => weight == weight.roundToDouble()
    ? weight.toStringAsFixed(0)
    : weight
          .toStringAsFixed(2)
          .replaceFirst(RegExp(r'0$'), '')
          .replaceAll('.', ',');

class Workout {
  Workout(this.name, this.date, Iterable<TrainingSet> sets)
    : sets = List.unmodifiable(sets);

  final String name;
  final DateTime date;
  final List<TrainingSet> sets;

  double get volume => sets.fold(0, (total, set) => total + set.volume);

  Map<String, Object> toJson() => {
    'name': name,
    'date': date.toIso8601String(),
    'sets': sets.map((set) => set.toJson()).toList(),
  };

  factory Workout.fromJson(Map<String, dynamic> json) => Workout(
    json['name'] as String,
    DateTime.parse(json['date'] as String),
    (json['sets'] as List).map(
      (set) => TrainingSet.fromJson(set as Map<String, dynamic>),
    ),
  );
}

class Journal {
  Journal({Iterable<Workout> workouts = const [], this.draft})
    : workouts = List.unmodifiable(workouts);

  final List<Workout> workouts;
  final Workout? draft;

  factory Journal.decode(String? raw) {
    if (raw == null) return Journal();
    final json = jsonDecode(raw) as Map<String, dynamic>;
    return Journal(
      workouts: (json['workouts'] as List).map(
        (workout) => Workout.fromJson(workout as Map<String, dynamic>),
      ),
      draft: json['draft'] == null
          ? null
          : Workout.fromJson(json['draft'] as Map<String, dynamic>),
    );
  }

  String encode() => jsonEncode({
    'workouts': workouts.map((workout) => workout.toJson()).toList(),
    'draft': draft?.toJson(),
  });
}

class JournalStore {
  JournalStore(this.preferences);

  final SharedPreferencesAsync preferences;
  static const key = 'training_journal_v1';

  Future<Journal> load() async =>
      Journal.decode(await preferences.getString(key));
  Future<void> save(Journal journal) =>
      preferences.setString(key, journal.encode());
}
