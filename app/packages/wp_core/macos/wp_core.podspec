# Audio-Kern (packages/audio-core/) als Flutter-FFI-Plugin für macOS.
# Die Quellen liegen in packages/audio-core/src; Classes/ enthält nur Weiterleitungen per #include.
Pod::Spec.new do |s|
  s.name             = 'wp_core'
  s.version          = '0.0.1'
  s.summary          = 'Woodshed Player audio core'
  s.description      = 'Playback with tempo change without pitch change, loop, system audio and microphone recording.'
  s.homepage         = 'https://github.com/ingen63/Woodshed-Player'
  s.license          = { :type => 'MIT' }
  s.author           = { 'Woodshed Player' => 'noreply@github.com' }
  s.source           = { :path => '.' }
  s.source_files     = 'Classes/**/*'
  s.dependency 'FlutterMacOS'
  s.platform = :osx, '14.0'
  s.frameworks = 'CoreAudio', 'AudioToolbox', 'Foundation'
  # Absoluter Pfad: Flutter bindet das Plugin über einen Symlink ein, relative Suchpfade zeigen sonst ins Leere.
  core = File.expand_path('../../../../packages/audio-core', File.realpath(__dir__))
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    # #9/AK7: no fused multiply-add, same samples as the web core and the tests (packages/audio-core/CMakeLists.txt)
    'OTHER_CFLAGS' => '$(inherited) -ffp-contract=off',
    'OTHER_CPLUSPLUSFLAGS' => '$(inherited) -ffp-contract=off',
    'HEADER_SEARCH_PATHS' => [
      "\"#{core}/include\"", "\"#{core}/src\"", "\"#{core}/third_party/miniaudio\"",
      "\"#{core}/third_party/signalsmith-stretch/include\"", "\"#{core}/third_party/signalsmith-linear/include\"",
      # #113: libFLAC (FLAC file of the microphone recording) and its config.h
      "\"#{core}/third_party/flac/include\"", "\"#{core}/third_party/flac/src/libFLAC/include\"",
      "\"#{core}/src/flac_config\""
    ].join(' '),
  }
end
