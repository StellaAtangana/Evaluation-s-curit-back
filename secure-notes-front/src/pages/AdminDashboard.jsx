import { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

function AdminDashboard() {
    const [users, setUsers] = useState([]);
    const navigate = useNavigate();
    const token = localStorage.getItem('token');
    useEffect(() => {fetchUsers();}, []);
    const fetchUsers = async () => {
        try {
            const res = await axios.get('http://localhost:3000/api/admin/users', {
                headers: { Authorization: `Bearer ${token}` }
            });
            setUsers(res.data);
        } catch (err) {
            console.error("Erreur lors de la récupération des utilisateurs");
        }
    };
    const handleBan = async (userId) => {
        if (!window.confirm("Confirmer le bannissement de cet utilisateur ?")) return;
        try {
            await axios.delete(`http://localhost:3000/api/admin/users/${userId}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            fetchUsers();
        } catch (err) {
            alert("Erreur du bannissement");
        }
    const fetchLogs = async() =>{
            try {
                const response = await fetch("http://localhost:3000/api/admin/logs", {
                    headers: {
                    "Authorization": `Bearer ${token}`,
                    "x-react-client": "true",
                },
                    }); 
                    if (!response.ok) {
                        throw new Error("Erreur lors de la récupération des logs");
                    }
                    const data = await response.json();
                    setLogs(data.logs);
                    setShowLogs(true);
} catch (error) {
console.error(error);
    }
};
    }
    };
    return (
        <div>
            <nav>
                <button onClick={() => navigate('/dashboard')}>Retour Dashboard</button>
            </nav>
            <h2>Panneau d'Administration</h2>
            <h3>Liste des utilisateurs</h3>
            <button onClick={fetchLogs} style={{ marginTop: "20px" }}>
        Voir l'historique</button>

            <table border="1" cellPadding="8">
                <thead>
                    <tr>
                        <th>ID</th>
                        <th>Email</th>
                        <th>Rôle</th>
                        <th>Action</th>
                    </tr>
                </thead>
                    {users.map(u => (
                        <tr key={u.id}>
                            <td>{u.id}</td>
                            <td>{u.email}</td>
                            <td>{u.role}</td>
                            <td>
                                <button onClick={() => handleBan(u.id)}style={{ color: 'red' }}>Bannir
                                </button>
                            </td>
                        </tr>
                    ))}
            </table>
            <button>Voir l'historique </button>
        </div>
    );
export default AdminDashboard;
