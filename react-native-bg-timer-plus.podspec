require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# Duplicate-install detection (pod install time). The original react-native-background-timer (or a
# fork) also defines the ObjC class RNBackgroundTimer: two copies fail to link ("duplicate symbol
# _OBJC_CLASS_$_RNBackgroundTimer") or register the module twice. Look at sibling packages in the
# same node_modules folder (works for npm/yarn; pnpm keeps each package isolated).
begin
  node_modules = File.expand_path("..", __dir__)
  node_modules = File.expand_path("..", node_modules) if File.basename(node_modules).start_with?("@")
  mine = File.realpath(__dir__)
  scan = File.basename(node_modules) == "node_modules" ? [File.join(node_modules, "*", "ios", "*.{h,m,mm}"), File.join(node_modules, "@*", "*", "ios", "*.{h,m,mm}")] : []
  Dir.glob(scan).each do |f|
    pkg_dir = File.expand_path("../..", f)
    next if File.realpath(pkg_dir) == mine
    next unless File.read(f).match?(/@interface\s+RNBackgroundTimer\b/)
    other = JSON.parse(File.read(File.join(pkg_dir, "package.json"))) rescue {}
    message = "[react-native-bg-timer-plus] #{other["name"]}@#{other["version"]} (#{pkg_dir}) also provides the native module " \
      "RNBackgroundTimer. Keep only one: alias it with " \
      "\"react-native-background-timer\": \"npm:react-native-bg-timer-plus@^#{package["version"]}\"."
    if ENV["BG_TIMER_PLUS_ALLOW_DUPLICATE"] == "1"
      Pod::UI.warn(message)
    else
      raise message
    end
  end
rescue Errno::ENOENT
  # Unusual layouts: skip the check rather than break pod install.
end

Pod::Spec.new do |s|
  s.name         = "react-native-bg-timer-plus"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.platforms    = { :ios => "12.4", :tvos => "12.4" }
  s.source       = { :git => "https://github.com/farisbasha/react-native-bg-timer-plus.git", :tag => "v#{s.version}" }

  s.source_files = "ios/**/*.{h,m,mm}"
  s.private_header_files = "ios/**/*.h"
  # Required-reason API declaration (mach_continuous_time = system boot time category).
  s.resource_bundles = { "RNBackgroundTimerPrivacyInfo" => ["ios/PrivacyInfo.xcprivacy"] }
  s.pod_target_xcconfig = {
    "GCC_PREPROCESSOR_DEFINITIONS" => "$(inherited) BG_TIMER_PLUS_VERSION=@\\\"#{package["version"]}\\\"",
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
  }

  if respond_to?(:install_modules_dependencies, true)
    # RN >= 0.71: adds React-Core / codegen / new-arch flags as needed.
    install_modules_dependencies(s)
  else
    s.dependency "React-Core"
  end
end
