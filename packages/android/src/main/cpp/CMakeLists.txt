# Android QuickJS bridge.
#
# QuickJS itself is vendored in `quickjs/` (MIT, see its LICENSE) rather than
# pulled from Maven: the version that ships must be the version that was tested,
# and no published artifact exposes the exact set of internals this bridge uses.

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

# `-fvisibility=hidden` keeps this QuickJS from colliding with another copy in
# the same app. The JNI entry points survive it because JNIEXPORT from jni.h is
# defined as visibility("default"), so they stay reachable by name at runtime.
target_compile_options(omni_quickjs PRIVATE
    -O2
    -fvisibility=hidden
    -D_GNU_SOURCE
    -DCONFIG_VERSION=\"2025-09-13\")

target_link_options(omni_quickjs PRIVATE -Wl,--exclude-libs,ALL)

target_link_libraries(omni_quickjs log m)
