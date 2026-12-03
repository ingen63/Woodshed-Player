# #54/AK1 (#177, M10): native parts of the desktop app on macOS, built by build.rs with cmake (BP1).
cmake_minimum_required(VERSION 3.20)
project(wp_native LANGUAGES OBJC)

add_library(wp_web_auth STATIC web_auth.m)
target_compile_options(wp_web_auth PRIVATE -fobjc-arc -Wall -Wextra -Werror)
