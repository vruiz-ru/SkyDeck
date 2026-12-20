cmake_minimum_required(VERSION 3.28)
project(SkyDeck VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(SKYDECK_TARGET_SIM "Enable simulation-only features (fault injection)" ON)
option(SKYDECK_BUILD_TESTS "Build SkyDeck unit tests" ON)

if(CMAKE_C_COMPILER_ID MATCHES "GNU|Clang")
  add_compile_options(-ffp-contract=off -Wall -Wextra)
endif()

if(SKYDECK_TARGET_SIM)
  add_compile_definitions(SKYDECK_TARGET_SIM=1)
else()
  add_compile_definitions(SKYDECK_TARGET_SIM=0)
endif()

if(SKYDECK_BUILD_TESTS)
  enable_testing()
endif()

add_subdirectory(firmware)
add_subdirectory(physics-core)
