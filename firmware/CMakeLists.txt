set(SKYDECK_FW_SOURCES
  src/stub.c
  src/cbor_codec.c
  src/crypto_hmac.c
  src/hal_nv_posix.c
  src/state_machine.c
)

add_library(skydeck_firmware STATIC ${SKYDECK_FW_SOURCES})

target_include_directories(skydeck_firmware PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}/include
)

if(CMAKE_C_COMPILER_ID MATCHES "GNU|Clang")
  target_compile_options(skydeck_firmware PRIVATE -Wall -Wextra -Werror)
endif()

if(CMAKE_C_FLAGS MATCHES "fsanitize=fuzzer")
  add_executable(fuzz_cbor tests/fuzz_cbor.c)
  target_link_libraries(fuzz_cbor PRIVATE skydeck_firmware)
  target_compile_options(fuzz_cbor PRIVATE -Wall -Wextra -Werror)
elseif(SKYDECK_BUILD_TESTS)
  add_executable(test_firmware_smoke tests/test_smoke.c)
  target_link_libraries(test_firmware_smoke PRIVATE skydeck_firmware)
  target_compile_definitions(test_firmware_smoke PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  add_test(NAME firmware_smoke COMMAND test_firmware_smoke)

  add_executable(test_firmware tests/test_firmware.c)
  target_link_libraries(test_firmware PRIVATE skydeck_firmware)
  target_compile_definitions(test_firmware PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  if(CMAKE_C_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(test_firmware PRIVATE -Wall -Wextra -Werror)
  endif()
  add_test(NAME firmware_smoke_suite COMMAND test_firmware)

  add_library(skydeck_firmware_nosim STATIC ${SKYDECK_FW_SOURCES})
  target_include_directories(skydeck_firmware_nosim PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/include
  )
  target_compile_definitions(skydeck_firmware_nosim PRIVATE
    SKYDECK_FORCE_TARGET_SIM_ZERO=1
  )
  if(CMAKE_C_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(skydeck_firmware_nosim PRIVATE -Wall -Wextra -Werror)
  endif()

  add_executable(test_firmware_nosim tests/test_firmware.c)
  target_link_libraries(test_firmware_nosim PRIVATE skydeck_firmware_nosim)
  target_compile_definitions(test_firmware_nosim PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
    SKYDECK_FORCE_TARGET_SIM_ZERO=1
  )
  if(CMAKE_C_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(test_firmware_nosim PRIVATE -Wall -Wextra -Werror)
  endif()
  add_test(NAME firmware_smoke_nosim COMMAND test_firmware_nosim)
  add_dependencies(test_firmware_smoke test_firmware test_firmware_nosim)
endif()
