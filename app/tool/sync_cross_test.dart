// #177/AK2 (docs/UMBAUPLAN-TAURI.md, M10): the Flutter half of the cross test of the sync. The Flutter app and the new
// app (packages/sync/cross/sync-cross.step.ts) take turns on the same cloud, an InMemoryProvider handed over as a file;
// tools/sync_cross_test.sh runs the steps 1 … 5. Steps 1, 3 and 5 run here, each a fresh start of the Flutter side on
// its stored library. Every step checks that the summary of its library equals the one the other side left (no
// conflict, no loss), plus its own changes. Libraries in memory, never the real library or a real account.
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:woodshed_player/library/library.dart';
import 'package:woodshed_player/sync/in_memory_provider.dart';
import 'package:woodshed_player/sync/sync_engine.dart';
import 'package:woodshed_player/sync/sync_service.dart';

import '../test/fakes.dart';

final dir = Platform.environment['WP_SYNC_CROSS_DIR'] ?? '';
final step =
    int.tryParse(Platform.environment['WP_SYNC_CROSS_STEP'] ?? '') ?? 0;

/// The clock of step [step], later with every step (the stamps decide what is newer).
var clock = DateTime.utc(2026, 11, 1, step);
void tick() => clock = clock.add(const Duration(seconds: 1));

/// Generated sources (no real audio), the same on both sides.
Uint8List source(String name) => Uint8List.fromList(utf8.encode('audio $name'));

File file(String name) => File('$dir/$name');

Map<String, Uint8List> readFiles(String name) {
  final f = file(name);
  if (!f.existsSync()) return {};
  final j = (jsonDecode(f.readAsStringSync()) as Map).cast<String, String>();
  return {for (final e in j.entries) e.key: base64Decode(e.value)};
}

void writeFiles(String name, Map<String, Uint8List> files) => file(name)
    .writeAsStringSync(
      jsonEncode({for (final e in files.entries) e.key: base64Encode(e.value)}),
    );

/// What both apps must agree on: tracks by original file name (title, artist, folder, speed, loops, audio file),
/// playlists by name, folder names. The same shape as `summary` of sync-cross.step.ts.
Map<String, Object?> summary(Library l, MemoryFileStore store) {
  String? folderName(String? id) =>
      id == null ? null : l.folders.where((f) => f.id == id).single.name;
  final byId = {for (final t in l.tracks) t.id: t};
  List<List<double>> loops(Track t) => [
    for (final r in t.loops.values)
      if (r != null) [r.start, r.end],
  ]..sort((a, b) => a[0].compareTo(b[0]));
  String? audio(Track t) {
    final b = store.files['Tracks/${t.fileName}'];
    return b == null ? null : base64Encode(b);
  }

  return {
    'tracks': {
      for (final t in l.tracks)
        t.originalFileName: {
          'title': t.title,
          'artist': t.artist,
          'folder': folderName(t.folderId),
          'speed': t.settings.speed,
          'loops': loops(t),
          'audio': audio(t),
        },
    },
    'playlists': {
      for (final p in l.playlists)
        p.name: [for (final id in p.entries) byId[id]!.originalFileName],
    },
    'folders': [for (final f in l.folders) f.name]..sort(),
  };
}

Map<String, Object?> readSummary(int of) =>
    (jsonDecode(file('summary-$of.json').readAsStringSync()) as Map).cast();

void writeSummary(Map<String, Object?> s) =>
    file('summary-$step.json')
        .writeAsStringSync(const JsonEncoder.withIndent('  ').convert(s));

void main() {
  test('#177/AK2 cross test of the sync, Flutter step $step', () async {
    expect(
      dir,
      isNotEmpty,
      reason: 'WP_SYNC_CROSS_DIR (tools/sync_cross_test.sh)',
    );
    expect([1, 3, 5], contains(step), reason: 'WP_SYNC_CROSS_STEP');
    final cloud = InMemoryProvider();
    for (final e in readFiles('cloud.json').entries) {
      cloud.putDirect(e.key, e.value);
    }
    final store = MemoryFileStore();
    store.files.addAll(readFiles('flutter.json'));
    final library = Library(
      store,
      probe: (_) => 2.5,
      readSource: (s) async => source(s),
      now: () => clock,
      saveDelay: Duration.zero,
      random: Random(1),
    );
    await library.load();
    final sync = CloudSync(
      cloud,
      library,
      eagerDownload: true,
      now: () => clock,
      changeDelay: const Duration(milliseconds: 20),
    );
    addTearDown(sync.dispose);
    Track byName(String n) =>
        library.tracks.singleWhere((t) => t.originalFileName == n);

    if (step == 1) {
      // the Flutter app starts the library and is first in the cloud
      final etudes = library.createFolder('Etudes');
      final a = (await library.importFiles([
        'a.mp3',
      ], folderId: etudes.id)).imported.single;
      final b = (await library.importFiles(['b.mp3'])).imported.single;
      tick();
      library.editMetadata(a.id, title: 'Alpha', artist: 'Synth');
      library.updateSettings(
        b.id,
        library.track(b.id)!.settings.copyWith(speed: 0.75),
      );
      final set = library.createPlaylist('Set');
      library.addToPlaylist(set.id, [a.id, b.id]);
      tick();
      await sync.sync();
    } else {
      // first what the new app left, unchanged
      await sync.sync();
      final expected = readSummary(step - 1);
      if (step == 3) {
        expect(summary(library, store), expected);
        // then changes of its own, on a track the other side changed too (another field)
        tick();
        library.editMetadata(
          byName('a.mp3').id,
          title: 'Alpha',
          artist: 'Synth 2',
        );
        final warmup = library.createPlaylist('Warmup');
        library.addToPlaylist(warmup.id, [
          byName('b.mp3').id,
          byName('c.mp3').id,
        ]);
        tick();
        await sync.sync();
        final tracks = (expected['tracks']! as Map)
            .cast<String, Map<String, Object?>>();
        tracks['a.mp3']!['artist'] = 'Synth 2';
        (expected['playlists']! as Map)['Warmup'] = ['b.mp3', 'c.mp3'];
      }
      expect(summary(library, store), expected);
    }
    expect(sync.status, SyncStatus.idle);
    expect(library.lastError, isNull);
    await library.save();
    writeSummary(summary(library, store));
    writeFiles('cloud.json', cloud.files);
    writeFiles('flutter.json', store.files);
  });
}
