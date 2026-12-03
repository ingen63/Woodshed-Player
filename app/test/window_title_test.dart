// Version, build date and commit in the window title (browser: tab title), to tell builds apart.
// The About dialog also shows the commit. Libraries live in temporary folders.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:woodshed_player/app/app_info.dart';
import 'package:woodshed_player/app/file_platform.dart';
import 'package:woodshed_player/main.dart';

import 'fakes.dart';

void main() {
  group('window title', () {
    test('has version, build date and commit', () {
      final b = BuildInfo.parse('v1.0.1', '2026-12-02', '68a619b');
      expect(b.commit, '68a619b');
      expect(
        b.windowTitle('1.0.1'),
        'Woodshed Player 1.0.1 · 2026-12-02 · 68a619b',
      );
    });

    test('keeps the «+» of a build with uncommitted changes', () {
      final b = BuildInfo.parse('', '2026-01-05', ' 68a619b+ ');
      expect(
        b.windowTitle('1.0.1'),
        'Woodshed Player 1.0.1 · 2026-01-05 · 68a619b+',
      );
    });

    test('leaves out unknown values with their separator', () {
      expect(BuildInfo.parse('', '', '').commit, isNull);
      expect(
        BuildInfo.parse('', '', '').windowTitle('1.0.1'),
        'Woodshed Player 1.0.1',
      );
      expect(
        BuildInfo.parse('', '', 'abc1234').windowTitle('1.0.1'),
        'Woodshed Player 1.0.1 · abc1234',
      );
      expect(
        BuildInfo.parse('', '2026-12-02').windowTitle('1.0.1'),
        'Woodshed Player 1.0.1 · 2026-12-02',
      );
      expect(const BuildInfo().windowTitle(''), 'Woodshed Player');
    });

    group('in the app', () {
      late Directory tmp;
      setUp(() => tmp = Directory.systemTemp.createTempSync('wp_title'));
      tearDown(() => tmp.deleteSync(recursive: true));

      testWidgets('window and tab show the title once the build is read', (
        tester,
      ) async {
        final app = TestApp(
          Directory('${tmp.path}/lib'),
          build: BuildInfo.parse('v1.0.1', '2026-12-02', '68a619b+'),
        );
        await tester.runAsync(app.library.load);
        await tester.pumpWidget(
          WoodshedApp(controller: app.controller, locale: testLocale),
        );
        await tester.pumpAndSettle();
        final title = 'Woodshed Player $appVersion · 2026-12-02 · 68a619b+';
        expect(app.files.windowTitles, [title]);
        expect(app.controller.windowTitle.value, title);
        expect(
          tester.widget<MaterialApp>(find.byType(MaterialApp)).title,
          title,
        );
      });

      testWidgets(
        'without build info the title stays the app name and version',
        (tester) async {
          final app = TestApp(Directory('${tmp.path}/lib'));
          await tester.runAsync(app.library.load);
          await tester.pumpWidget(
            WoodshedApp(controller: app.controller, locale: testLocale),
          );
          await tester.pumpAndSettle();
          expect(app.files.windowTitles, ['Woodshed Player $appVersion']);
        },
      );

      testWidgets('About shows the commit', (tester) async {
        tester.view.physicalSize = const Size(1100, 900);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final app = TestApp(
          Directory('${tmp.path}/lib'),
          build: BuildInfo.parse('v1.0.1', '2026-12-02', '68a619b'),
        );
        await tester.runAsync(app.library.load);
        await tester.pumpWidget(
          WoodshedApp(controller: app.controller, locale: testLocale),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('libraryMoreMenu')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('aboutButton')));
        await tester.pumpAndSettle();
        expect(find.text(de.aboutCommit('68a619b')), findsOneWidget);
      });

      testWidgets('About hides an unknown commit', (tester) async {
        tester.view.physicalSize = const Size(1100, 900);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final app = TestApp(Directory('${tmp.path}/lib'));
        await tester.runAsync(app.library.load);
        await tester.pumpWidget(
          WoodshedApp(controller: app.controller, locale: testLocale),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('libraryMoreMenu')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('aboutButton')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('aboutCommit')), findsNothing);
      });
    });

    group('builds stamp the commit', () {
      String read(String path) => File(path).readAsStringSync();

      test('macOS writes WPGitCommit with «+» for changes', () {
        final s = read('tool/stamp_build_info.sh');
        expect(s, contains('rev-parse --short HEAD'));
        expect(s, contains('diff --quiet HEAD'));
        expect(s, contains("':(top,exclude)app/macos/Podfile.lock'"));
        expect(s, contains('"WPGitCommit:\$commit"'));
        expect(
          read('macos/Runner/MainFlutterWindow.swift'),
          contains('"windowTitle"'),
        );
      });

      for (final os in ['windows', 'linux']) {
        test('$os defines WP_GIT_COMMIT and sets the title', () {
          final cmake = read('$os/runner/CMakeLists.txt');
          expect(cmake, contains('git rev-parse --short HEAD'));
          expect(cmake, contains('git diff --quiet HEAD'));
          expect(cmake, contains('WP_GIT_COMMIT='));
          final channel = read(
            os == 'windows'
                ? 'windows/runner/files_channel.cpp'
                : 'linux/runner/files_channel.cc',
          );
          expect(channel, contains('"windowTitle"'));
          expect(channel, contains('WP_GIT_COMMIT'));
        });
      }

      // the Flutter web app of older tags on Pages
      test('web build of pages.yml passes the commit', () {
        expect(
          read('../.github/workflows/pages.yml'),
          contains(
            '--dart-define=WP_GIT_COMMIT="\$(git rev-parse --short HEAD)"',
          ),
        );
      });

      // #178: the packages of release.yml and the new web app on Pages come from tools/build_tauri.sh
      test('web build of release.yml passes the commit', () {
        expect(
          read('../.github/workflows/release.yml'),
          contains('tools/build_tauri.sh web'),
        );
        expect(
          read('../tools/build_tauri.sh'),
          contains(
            'export WP_GIT_COMMIT="\${WP_GIT_COMMIT:-\$(git rev-parse --short HEAD)}"',
          ),
        );
      });
    });
  });
}
