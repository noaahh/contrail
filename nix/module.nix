# services.contrail: the server as a systemd unit with a dynamic user. Its
# state (the SQLite store and downloaded airport data) is /var/lib/contrail.
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.contrail;
  settingsFile = (pkgs.formats.json { }).generate "contrail.json" cfg.settings;
in
{
  options.services.contrail = {
    enable = lib.mkEnableOption "Contrail, the air traffic over home as the sky you see";

    package = lib.mkOption {
      type = lib.types.package;
      description = "The contrail package to run.";
    };

    address = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
      description = "Address to listen on. The default suits a reverse proxy on the same host.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 8730;
      description = "Port to listen on.";
    };

    settings = lib.mkOption {
      type = (pkgs.formats.json { }).type;
      default = { };
      example = {
        location.eyeHeightM = 11;
        radiusNm = 60;
      };
      description = ''
        The contents of config.json (see config.example.json). It ends up in
        the world-readable Nix store, so give the location through
        `environmentFile` if where you live should stay out of it.
      '';
    };

    environmentFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      example = "/run/secrets/contrail.env";
      description = ''
        A file of environment variables read by systemd, for what should not
        be in the store: HOME_LAT and HOME_LON (and HOME_ALT, RADIUS_NM)
        override the location in `settings`.
      '';
    };

    apnsKeyFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      example = "/run/secrets/contrail-apns.p8";
      description = ''
        The Apple push key (.p8) for alerts on the phone app, handed to the
        service as a systemd credential, so only root needs to read it. The
        other values go in `settings.apns`: keyId, teamId and bundleId.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    systemd.services.contrail = {
      description = "Contrail";
      wantedBy = [ "multi-user.target" ];
      wants = [ "network-online.target" ];
      after = [ "network-online.target" ];
      environment = {
        HOST = cfg.address;
        PORT = toString cfg.port;
        DATA_DIR = "/var/lib/contrail";
        PLANE_GAZING_CONFIG = settingsFile;
        HOME = "/var/lib/contrail";
      }
      // lib.optionalAttrs (cfg.apnsKeyFile != null) {
        APNS_KEY_FILE = "%d/apns.p8"; # the credentials directory
      };
      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        EnvironmentFile = lib.mkIf (cfg.environmentFile != null) cfg.environmentFile;
        LoadCredential = lib.mkIf (cfg.apnsKeyFile != null) "apns.p8:${cfg.apnsKeyFile}";
        Restart = "on-failure";
        RestartSec = 5;
        DynamicUser = true;
        StateDirectory = "contrail";
        WorkingDirectory = "/var/lib/contrail";
        # Bun's JIT writes and executes memory, so no MemoryDenyWriteExecute.
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        PrivateDevices = true;
        ProtectKernelTunables = true;
        ProtectKernelModules = true;
        ProtectControlGroups = true;
        RestrictAddressFamilies = [
          "AF_INET"
          "AF_INET6"
          "AF_UNIX"
        ];
        RestrictNamespaces = true;
        LockPersonality = true;
      };
    };
  };
}
