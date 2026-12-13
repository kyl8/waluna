use std::net::Ipv4Addr;

use network_interface::{Addr, NetworkInterface, NetworkInterfaceConfig};
use serde::Serialize;

#[derive(Serialize)]
pub struct NetworkAddress {
    ip: Ipv4Addr,
    name: String,
}

#[tauri::command]
pub fn waluna_network_addresses() -> Result<Vec<NetworkAddress>, String> {
    let interfaces = NetworkInterface::show().map_err(|error| error.to_string())?;
    Ok(ipv4_addresses(interfaces))
}

fn ipv4_addresses(interfaces: Vec<NetworkInterface>) -> Vec<NetworkAddress> {
    let mut addresses = Vec::new();
    for interface in interfaces.into_iter().filter(|it| !it.internal) {
        for addr in interface.addr {
            let Addr::V4(addr) = addr else { continue };
            let ip = addr.ip;
            if !(ip.is_loopback() || ip.is_link_local() || ip.is_unspecified()
                || ip.is_multicast() || ip.is_broadcast())
            {
                addresses.push(NetworkAddress { ip, name: interface.name.clone() });
            }
        }
    }
    addresses.sort_by_key(|addr| {
        let ip = addr.ip;
        let rank = if ip.octets().starts_with(&[192, 168]) { 0 }
            else if ip.is_private() { 1 } else { 2 };
        (rank, ip)
    });
    addresses.dedup_by_key(|addr| addr.ip);
    addresses
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_home_lan_and_keeps_other_adapters_selectable() {
        let interfaces = ["26.1.2.3", "172.26.0.1", "192.168.1.7", "127.0.0.2", "192.168.1.7"]
            .into_iter()
            .map(|ip| NetworkInterface::new_afinet("test", ip.parse().unwrap(), None, None, 0, false))
            .collect();
        let addresses = ipv4_addresses(interfaces);
        let ips = addresses.iter().map(|addr| addr.ip.to_string()).collect::<Vec<_>>();
        assert_eq!(ips, ["192.168.1.7", "172.26.0.1", "26.1.2.3"]);
    }
}
