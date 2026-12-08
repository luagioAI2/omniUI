# Android QuickJS bridge.
#
# QuickJS itself is vendored in `quickjs/` (MIT, see its LICENSE) rather than
# pulled from Maven: the version that ships must be the version that was tested,
# and no published artifact exposes the exact set of internals this bridge uses.
#
# `cmake_minimum_required` and `project()` are mandatory for the Android Gradle
# plugin. They were missing while this file had only ever been driven by a host
# gcc command line, which is exactly why the first real build failed here.

cmake_minimum_required(VERSION 3.22)

project(omni_quickjs LANGUAGES C)

add_library(omni_quickjs SHARED
    omni_quickjs.c
    quickjs/quickjs.c
    quickjs/cutils.c
    quickjs/libregexp.c
    quickjs/libunicode.c
    quickjs/dtoa.c)

target_include_directories(omni_quickjs PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/quickjs)

# `-fvisibility=hidden` keeps this QuickJS from colliding with another copy in the
# same app. The JNI entry points survive it because omni_quickjs.c marks them with
# an explicit visibility("default") attribute — JNIEXPORT alone is not enough on
# every toolchain, which was confirmed by reading the export table rather than
# trusting the specification.
target_compile_options(omni_quickjs PRIVATE
    -O2
    -fvisibility=hidden
    -D_GNU_SOURCE
    -DCONFIG_VERSION=\"2025-09-13\")

target_link_options(omni_quickjs PRIVATE -Wl,--exclude-libs,ALL)

# `log` is the NDK's logging library and does not exist in a host build, which is
# why omni_quickjs.c falls back to stderr when __ANDROID__ is undefined.
find_library(log-lib log)
if(log-lib)
    target_link_libraries(omni_quickjs ${log-lib})
endif()
target_link_libraries(omni_quickjs m)
