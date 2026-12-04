#define _GNU_SOURCE
#include <fcntl.h>
#include <linux/landlock.h>
#include <linux/prctl.h>
#include <seccomp.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <unistd.h>

/* Debian 12 headers predate the ABI 3 truncate right. */
#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif

static int restrict_path(int rules, const char *path, uint64_t rights) {
  int fd = open(path, O_PATH | O_CLOEXEC);
  if (fd < 0) return -1;
  struct landlock_path_beneath_attr rule = { .allowed_access = rights, .parent_fd = fd };
  int result = syscall(SYS_landlock_add_rule, rules, LANDLOCK_RULE_PATH_BENEATH, &rule, 0);
  close(fd);
  return result;
}

static int restrict_files(const char *program) {
  int abi = syscall(SYS_landlock_create_ruleset, NULL, 0, LANDLOCK_CREATE_RULESET_VERSION);
  if (abi < 3) return -1;
  uint64_t read = LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR;
  uint64_t execute = LANDLOCK_ACCESS_FS_EXECUTE | LANDLOCK_ACCESS_FS_READ_FILE;
  uint64_t work = read | LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_MAKE_REG |
    LANDLOCK_ACCESS_FS_REMOVE_FILE | LANDLOCK_ACCESS_FS_TRUNCATE;
  struct landlock_ruleset_attr attr = { .handled_access_fs =
    work | LANDLOCK_ACCESS_FS_EXECUTE | LANDLOCK_ACCESS_FS_REMOVE_DIR |
    LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_DIR | LANDLOCK_ACCESS_FS_MAKE_SOCK |
    LANDLOCK_ACCESS_FS_MAKE_FIFO | LANDLOCK_ACCESS_FS_MAKE_BLOCK | LANDLOCK_ACCESS_FS_MAKE_SYM |
    LANDLOCK_ACCESS_FS_REFER };
  int rules = syscall(SYS_landlock_create_ruleset, &attr, sizeof(attr), 0);
  if (rules < 0) return -1;
  int valid = restrict_path(rules, ".", work) == 0 &&
    restrict_path(rules, "/usr/lib", read | LANDLOCK_ACCESS_FS_EXECUTE) == 0 &&
    restrict_path(rules, "/etc/ld.so.cache", LANDLOCK_ACCESS_FS_READ_FILE) == 0 &&
    restrict_path(rules, program, execute) == 0 &&
    syscall(SYS_landlock_restrict_self, rules, 0) == 0;
  close(rules);
  return valid ? 0 : -1;
}

static int limit(int resource, rlim_t value) {
  struct rlimit bounds = { value, value };
  return setrlimit(resource, &bounds);
}

int main(int argc, char *argv[]) {
  if (argc < 2 || getuid() == 0 ||
      (strcmp(argv[1], "/usr/bin/ffmpeg") && strcmp(argv[1], "/usr/bin/ffprobe"))) return 125;
  if (limit(RLIMIT_CPU, 45) || limit(RLIMIT_AS, 768ULL * 1024 * 1024) ||
      limit(RLIMIT_FSIZE, 40ULL * 1024 * 1024) || limit(RLIMIT_NOFILE, 64) ||
      limit(RLIMIT_CORE, 0) || prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
      restrict_files(argv[1])) return 125;

  scmp_filter_ctx filter = seccomp_init(SCMP_ACT_ALLOW);
  if (!filter) return 125;
  int blocked[] = { SCMP_SYS(socket), SCMP_SYS(socketpair), SCMP_SYS(connect),
    SCMP_SYS(io_uring_setup), SCMP_SYS(ptrace), SCMP_SYS(unshare), SCMP_SYS(setns),
    SCMP_SYS(kill), SCMP_SYS(tkill), SCMP_SYS(tgkill), SCMP_SYS(pidfd_open),
    SCMP_SYS(pidfd_send_signal), SCMP_SYS(pidfd_getfd),
    SCMP_SYS(process_vm_readv), SCMP_SYS(process_vm_writev) };
  for (unsigned i = 0; i < sizeof(blocked) / sizeof(blocked[0]); i++)
    if (seccomp_rule_add(filter, SCMP_ACT_ERRNO(1), blocked[i], 0)) return 125;
  if (seccomp_load(filter)) return 125;
  seccomp_release(filter);
  execv(argv[1], argv + 1);
  return 125;
}
