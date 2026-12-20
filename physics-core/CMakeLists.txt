add_library(skydeck_physics_core STATIC
  src/stub.cpp
)

target_include_directories(skydeck_physics_core PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}/include
)

if(SKYDECK_BUILD_TESTS)
  add_executable(test_abi_smoke tests/test_abi_smoke.cpp)
  target_link_libraries(test_abi_smoke PRIVATE skydeck_physics_core)
  target_compile_definitions(test_abi_smoke PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  add_test(NAME physics_abi_smoke COMMAND test_abi_smoke)
endif()
