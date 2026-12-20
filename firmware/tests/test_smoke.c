#include "skydeck_proto.h"

#include <stdio.h>
#include <stdlib.h>

static long get_file_size(const char* path) {
    FILE* f = fopen(path, "rb");
    if (f == NULL) {
        return -1;
    }
    if (fseek(f, 0, SEEK_END) != 0) {
        fclose(f);
        return -1;
    }
    long size = ftell(f);
    fclose(f);
    return size;
}

int main(void) {
    if (SKYDECK_OK != 0) {
        fprintf(stderr, "FAIL: SKYDECK_OK=%d expected 0\n", (int)SKYDECK_OK);
        return EXIT_FAILURE;
    }
    if (ERR_FAULT_INJECTION_DISABLED != -8) {
        fprintf(stderr, "FAIL: ERR_FAULT_INJECTION_DISABLED=%d expected -8\n",
                (int)ERR_FAULT_INJECTION_DISABLED);
        return EXIT_FAILURE;
    }

    const char* vec_path = SKYDECK_SOURCE_DIR "/specs/test-vectors/sim_control_input_24b.bin";
    long size = get_file_size(vec_path);
    if (size != 24L) {
        fprintf(stderr, "FAIL: %s size=%ld expected 24\n", vec_path, size);
        return EXIT_FAILURE;
    }

    if (skydeck_proto_smoke_check() != SKYDECK_OK) {
        fprintf(stderr, "FAIL: skydeck_proto_smoke_check() != SKYDECK_OK\n");
        return EXIT_FAILURE;
    }

    return EXIT_SUCCESS;
}
