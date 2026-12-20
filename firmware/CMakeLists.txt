add_library(skydeck_firmware STATIC
  src/stub.c
)

target_include_directories(skydeck_firmware PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}/include
)

if(SKYDECK_BUILD_TESTS)
  add_executable(test_firmware_smoke tests/test_smoke.c)
  target_link_libraries(test_firmware_smoke PRIVATE skydeck_firmware)
  target_compile_definitions(test_firmware_smoke PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  add_test(NAME firmware_smoke COMMAND test_firmware_smoke)
endif()
