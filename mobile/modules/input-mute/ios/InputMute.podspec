Pod::Spec.new do |s|
  s.name           = 'InputMute'
  s.version        = '1.0.0'
  s.summary        = 'Tell when iOS mutes the microphone of this app'
  s.author         = 'LearnHarness'
  s.homepage       = 'https://github.com/amosblomqvist/learnharness'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
